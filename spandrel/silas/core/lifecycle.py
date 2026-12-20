"""SIL001 SILAS Core Application Engine, SIL002 AI Application Lifecycle Manager, SIL023 AI Service Recovery,
SIL024 AI Maintenance Mode.

``SilasApp`` is the composition root.  Components start in dependency order, stop in reverse order, and a supervisor
restarts unhealthy components with bounded exponential back-off (circuit-breaker style).
"""
from __future__ import annotations
import logging
import os
import threading
import time
from dataclasses import dataclass, field
from typing import Callable

from ..errors import MaintenanceMode, SilasError, ValidationError
from .audit import AuditEngine
from .config import ConfigManager, Settings
from .db import Database, MigrationRunner, now
from .events import EventBus
from .exceptions import ExceptionManager
from .features import FeatureManager
from .gateway import RequestGateway, ResponseGateway
from .health import Diagnostics, HealthMonitor
from .jobs import DbQueue, JobProcessor, RedisQueue, TaskScheduler
from .metering import UsageMeter
from .orchestration import Orchestrator
from .registry import DependencyManager, ModuleDiscovery, ServiceDescriptor, ServiceRegistry
from .schema import ALL_MIGRATIONS
from .security import PortalSSO, SecretBox, TokenService
from .service_descriptor import ALL_SERVICES
from .sessions import SessionManager
from .tenancy import TenantService, UserService
from .util import jdumps

log = logging.getLogger("silas.lifecycle")

STATES = ("created", "starting", "running", "degraded", "stopping", "stopped", "failed")


@dataclass
class Component:
    name: str
    start: Callable[[], None] = lambda: None
    stop: Callable[[], None] = lambda: None
    check: Callable[[], bool] | None = None
    depends_on: list[str] = field(default_factory=list)
    optional: bool = False
    status: str = "created"
    restarts: int = 0
    restart_times: list[float] = field(default_factory=list)
    last_error: str | None = None


class LifecycleManager:
    def __init__(self, events: EventBus | None = None, audit: AuditEngine | None = None):
        self.components: dict[str, Component] = {}
        self.events, self.audit = events, audit
        self.state = "created"
        self._lock = threading.RLock()

    def add(self, c: Component) -> None:
        if c.name in self.components:
            raise ValidationError(f"duplicate component {c.name}")
        self.components[c.name] = c

    def order(self) -> list[str]:
        dm = DependencyManager()
        for c in self.components.values():
            dm.add(ServiceDescriptor(c.name, depends_on=c.depends_on))
        return dm.start_order()

    def _emit(self, topic: str, payload: dict):
        if self.events:
            self.events.publish(topic, payload)

    def start(self) -> dict:
        with self._lock:
            self.state = "starting"
            started = []
            for name in self.order():
                c = self.components[name]
                blocked = [d for d in c.depends_on if self.components[d].status != "running"]
                if blocked:
                    c.status, c.last_error = "skipped", f"dependencies not running: {blocked}"
                    if not c.optional:
                        return self._abort(started, name, SilasError(c.last_error))
                    continue
                try:
                    c.start()
                    c.status, c.last_error = "running", None
                    started.append(name)
                    self._emit("lifecycle.component.started", {"name": name})
                except Exception as exc:
                    c.status, c.last_error = "failed", f"{type(exc).__name__}: {exc}"
                    log.error("component %s failed to start: %s", name, c.last_error)
                    if not c.optional:
                        return self._abort(started, name, exc)
            self.state = "running" if all(c.status == "running" for c in self.components.values()) else "degraded"
            self._emit("lifecycle.started", {"state": self.state})
            return self.status()

    def _abort(self, started: list[str], failed: str, exc: Exception) -> dict:
        for n in reversed(started):
            try:
                self.components[n].stop()
                self.components[n].status = "stopped"
            except Exception:
                log.exception("rollback stop of %s failed", n)
        self.state = "failed"
        self._emit("lifecycle.failed", {"component": failed, "error": str(exc)})
        raise SilasError(f"startup failed at component '{failed}': {exc}") from exc

    def stop(self, timeout_s: float = 10.0) -> dict:
        """Graceful shutdown (OPS028): reverse dependency order; each stop bounded by timeout."""
        with self._lock:
            self.state = "stopping"
            deadline = time.monotonic() + timeout_s
            for name in reversed(self.order()):
                c = self.components[name]
                if c.status not in ("running", "failed"):
                    continue
                t = threading.Thread(target=self._safe_stop, args=(c,), daemon=True)
                t.start()
                t.join(max(0.1, deadline - time.monotonic()))
                if t.is_alive():
                    c.status, c.last_error = "stopped", "stop timed out"
            self.state = "stopped"
            self._emit("lifecycle.stopped", {})
            return self.status()

    @staticmethod
    def _safe_stop(c: Component):
        try:
            c.stop()
            c.status = "stopped"
        except Exception as exc:
            c.last_error = f"{type(exc).__name__}: {exc}"
            c.status = "stopped"

    def status(self) -> dict:
        return {"state": self.state, "components": {n: {"status": c.status, "restarts": c.restarts, "error": c.last_error, "optional": c.optional}
                                                     for n, c in self.components.items()}}

    # ---- SIL023 recovery
    def recover_cycle(self, *, max_restarts: int = 3, window_s: float = 300.0, base_backoff_s: float = 0.0, sleep=time.sleep) -> list[dict]:
        actions = []
        for name in self.order():
            c = self.components[name]
            if c.check is None or c.status not in ("running", "failed", "degraded"):
                continue
            try:
                healthy = bool(c.check())
            except Exception:
                healthy = False
            if healthy:
                if c.status in ("failed", "degraded"):
                    c.status = "running"
                continue
            t = time.monotonic()
            c.restart_times = [x for x in c.restart_times if t - x < window_s]
            if len(c.restart_times) >= max_restarts:
                c.status = "failed"
                actions.append({"component": name, "action": "gave_up", "restarts": len(c.restart_times)})
                self._emit("recovery.gave_up", {"component": name})
                continue
            if base_backoff_s:
                sleep(base_backoff_s * (2 ** len(c.restart_times)))
            c.restart_times.append(t)
            c.restarts += 1
            try:
                try:
                    c.stop()
                except Exception:
                    pass
                c.start()
                c.status, c.last_error = "running", None
                actions.append({"component": name, "action": "restarted", "attempt": c.restarts})
                self._emit("recovery.restarted", {"component": name})
                if self.audit:
                    self.audit.record("recovery.restart", target=name)
            except Exception as exc:
                c.status, c.last_error = "failed", f"{type(exc).__name__}: {exc}"
                actions.append({"component": name, "action": "restart_failed", "error": c.last_error})
        if actions:
            self.state = "degraded" if any(c.status != "running" for c in self.components.values()) else "running"
        return actions


class Maintenance:
    """SIL024: platform-wide maintenance mode, optionally scheduled; admins remain able to work."""
    KEY = "platform.maintenance"

    def __init__(self, config: ConfigManager, audit: AuditEngine | None = None, jobs: JobProcessor | None = None):
        self.config, self.audit, self.jobs = config, audit, jobs

    def _state(self) -> dict:
        return self.config.get(self.KEY, "*", {}) or {}

    def active(self) -> bool:
        s = self._state()
        if not s.get("enabled"):
            return False
        t = now()
        if s.get("starts_at") and t < s["starts_at"]:
            return False
        if s.get("ends_at") and t >= s["ends_at"]:
            return False
        return True

    def message(self) -> str:
        s = self._state()
        msg = s.get("message") or "SILAS is undergoing scheduled maintenance."
        if s.get("ends_at"):
            msg += f" Expected back at {time.strftime('%H:%M UTC', time.gmtime(s['ends_at']))}."
        return msg

    def enable(self, *, actor: str, message: str = "", starts_at: float | None = None, ends_at: float | None = None) -> dict:
        if ends_at and starts_at and ends_at <= starts_at:
            raise ValidationError("ends_at must be after starts_at")
        self.config.set(self.KEY, {"enabled": True, "message": message, "starts_at": starts_at, "ends_at": ends_at, "by": actor}, actor=actor, reason="maintenance on")
        if self.audit:
            self.audit.record("maintenance.enable", actor=actor, detail={"starts_at": starts_at, "ends_at": ends_at})
        return self._state()

    def disable(self, *, actor: str) -> dict:
        self.config.set(self.KEY, {"enabled": False, "by": actor}, actor=actor, reason="maintenance off")
        if self.audit:
            self.audit.record("maintenance.disable", actor=actor)
        return self._state()

    def status(self) -> dict:
        return {"active": self.active(), **self._state()}


class SilasApp:
    """Composition root.  Build with ``SilasApp.create(settings)``."""

    def __init__(self, settings: Settings, db: Database | None = None):
        self.settings = settings
        self.started_at: float | None = None
        self.db = db or Database(settings.database_url)
        self.migrations = MigrationRunner(self.db, ALL_MIGRATIONS)
        self.audit = AuditEngine(self.db)
        self.config = ConfigManager(self.db, defaults={"ollama.url": settings.ollama_url})
        self.events = EventBus(self.db)
        queue = RedisQueue(settings.redis_url) if settings.redis_url else DbQueue(self.db)
        self.jobs = JobProcessor(queue, base_delay=1.0)
        self.scheduler = TaskScheduler(self.db, self.jobs)
        self.registry = ServiceRegistry(self.db)
        self.dependencies = DependencyManager()
        self.health = HealthMonitor(self.db, self.registry)
        self.exceptions = ExceptionManager(self.db)
        self.features = FeatureManager(self.db, prerequisites={"chat.rag": ["knowledge.search"], "chat.streaming": ["chat.basic"]})
        self.metering = UsageMeter(self.db, self.config)
        self.tenants = TenantService(self.db)
        self.users = UserService(self.db)
        self.sessions = SessionManager(self.db)
        self.maintenance = Maintenance(self.config, self.audit, self.jobs)
        self.orchestrator = Orchestrator(audit=self.audit, events=self.events)
        fernet = settings.fernet_key
        if not fernet and settings.secret_key:   # services sharing SILAS_SECRET_KEY must read each other's encrypted provider keys
            import base64, hashlib
            fernet = base64.urlsafe_b64encode(hashlib.sha256(b"silas-fernet|" + settings.secret_key.encode()).digest()).decode()
        self.secret_box = SecretBox(fernet)
        self.tokens = TokenService(settings.secret_key or "dev-only-secret-change-me-0123456789", settings.token_ttl_s)
        self.sso = None
        if settings.portal_sso_secret or settings.portal_sso_public_key_pem:
            self.sso = PortalSSO(secret=settings.portal_sso_secret, public_key_pem=settings.portal_sso_public_key_pem,
                                 issuer=settings.portal_sso_issuer, audience=settings.portal_sso_audience, tenant_id=settings.default_tenant)
        self.gateway = RequestGateway(self)
        self.responses = ResponseGateway()
        self.diagnostics = Diagnostics(self)
        self.lifecycle = LifecycleManager(self.events, self.audit)
        self.models = None
        self.chat = None
        self.knowledge = None
        self.edu = None
        self.doc = None
        self.res = None
        self.ana = None
        self.web = None
        self.agt = None
        self.ins = None
        self.sec = None
        self.intg = None
        self.adm = None
        self.ops = None
        self.privacy = None
        self.model_registry = None
        self.model_router = None

    # ---------- construction
    @classmethod
    def create(cls, settings: Settings | None = None, db: Database | None = None, *, migrate: bool = True) -> "SilasApp":
        app = cls(settings or Settings.from_env(), db)
        if migrate:
            app.migrations.upgrade()
        elif "tenants" not in app.db.tables():
            return app            # un-migrated database: caller (e.g. a tool) must migrate before using the services
        app.tenants.ensure(app.settings.default_tenant, app.settings.default_tenant_name)
        app._wire_services()
        return app

    def _wire_services(self):
        from ..models.install import install_models
        from ..chat.install import install_chat
        from ..knowledge.install import install_knowledge
        from ..edu.install import install_edu
        for d in ALL_SERVICES:
            self.dependencies.add(d)
            self.registry.register(d)
        install_models(self)
        install_knowledge(self)
        install_chat(self)
        install_edu(self)
        from ..doc.install import install_doc
        install_doc(self)
        from ..res.install import install_res
        install_res(self)
        from ..ana.install import install_ana
        install_ana(self)
        from ..ext.install import install_web
        install_web(self)
        from ..agt.install import install_agt
        install_agt(self)
        from ..ins.install import install_ins
        install_ins(self)
        from ..sec.install import install_sec
        install_sec(self)
        from ..intg.install import install_intg
        install_intg(self)
        from ..adm.install import install_adm
        install_adm(self)
        from ..ops.install import install_ops
        install_ops(self)
        from .privacy_hub import install_privacy
        install_privacy(self)
        self.jobs.register("platform.cleanup", self._job_cleanup)
        self.scheduler.schedule("platform.cleanup", "platform.cleanup", 3600, start_in=3600)
        self.health.register("database", lambda: {"status": "healthy" if self.db.scalar("SELECT 1") == 1 else "unhealthy"})
        self.health.register("queue", lambda: {"status": "healthy", **self.jobs.monitor()})
        self.lifecycle.add(Component("database", start=lambda: self.migrations.upgrade(), check=lambda: self.db.scalar("SELECT 1") == 1))
        self.lifecycle.add(Component("workers", start=lambda: self.jobs.start(self.settings.worker_count, ("default", "scheduled", "knowledge")),
                                     stop=self.jobs.stop, depends_on=["database"]))
        self.lifecycle.add(Component("scheduler", start=self.scheduler.start, stop=self.scheduler.stop, depends_on=["database", "workers"]))
        self.lifecycle.add(Component("health-monitor", start=lambda: self.health.start(30), stop=self.health.stop, depends_on=["database"], optional=True))

    def _job_cleanup(self, job: dict) -> dict:
        n_sessions = self.sessions.expire_stale()
        cutoff = now() - 30 * 86400
        n_jobs = self.db.execute("DELETE FROM jobs WHERE status IN ('done','dead') AND finished_at<?", [cutoff])
        n_health = self.db.execute("DELETE FROM health_checks WHERE checked_at<?", [now() - 14 * 86400])
        return {"sessions_expired": n_sessions, "jobs_deleted": n_jobs, "health_rows_deleted": n_health}

    # ---------- lifecycle
    def start(self) -> dict:
        self.started_at = now()
        res = self.lifecycle.start()
        self.audit.record("platform.start", detail={"state": res["state"]})
        return res

    def stop(self) -> dict:
        res = self.lifecycle.stop()
        self.audit.record("platform.stop")
        return res

    # ---------- authentication helpers
    def login_with_portal(self, assertion: str):
        """Portal SSO -> local user -> SILAS bearer token (INTG003 foundation)."""
        if not self.sso:
            raise ValidationError("portal SSO is not configured (SILAS_PORTAL_SSO_SECRET or SILAS_PORTAL_SSO_PUBLIC_KEY_PEM)")
        p = self.sso.authenticate(assertion)
        ext = PortalSSO.external_id(p)
        user = self.users.upsert_external(p.tenant_id, ext, role=p.role, email=p.email, display_name=p.display_name)
        principal = self.users.principal(user["id"])
        principal.via = "portal_sso"
        self.audit.record("auth.portal_sso", actor=user["id"], tenant_id=p.tenant_id, detail={"role": p.role})
        return principal, self.tokens.issue(principal)
