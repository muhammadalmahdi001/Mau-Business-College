"""Assembles the INTG subsystem and installs it into a SilasApp as ``app.intg``.

Background jobs: outbox delivery every minute, connector health probes every five minutes, webhook retries every two minutes, one nightly maintenance (nonce purge, report build, cache purge).
Scheduled data syncs are **not** started automatically: the registrar runs a dry run, then an apply (or schedules it with config ``intg.auto_sync``, default off) - a sync changes who can sign in.
"""
from __future__ import annotations

from types import SimpleNamespace

from ..core.db import now
from ..core.privacy_hub import DataSet, Provider
from ..core.security import Principal
from .academic import CalendarSync, ContentSync, CourseSync, ProgrammeSync, ResourceService, ResourceSync, TimetableService, TimetableSync
from .audit import CrossSystemAudit
from .connectors import ConnectorRegistry
from .health import HealthMonitor
from .notify import Notifications
from .outbox import Outbox
from .records import StudentRecords
from .reporting import Reporting
from .signing import SignedRequests
from .sso import SsoManager
from .support import SupportBridge
from .sync import ProfileService, ProfileSync, RoleSync, SyncControl, UserSync
from .versions import VersionManager
from .webhooks import Webhooks

INTG_FEATURES = tuple(f"intg.{n}" for n in ("connectors", "sso", "sync", "profiles", "roles", "academic", "content", "resources", "calendar", "timetable", "support", "records", "notifications", "reporting", "health", "versions", "webhooks", "outbox", "audit"))
CONFIG_DEFAULTS = {"intg.allow_loopback": False, "intg.allow_private_hosts": True, "intg.sso_allow_admin": False, "intg.sso_secrets": [], "intg.sync_allow_admin": False, "intg.role_sync_max_role": "registrar", "intg.auto_sync": False,
                   "intg.records_cache_ttl_s": 120, "intg.records_stale_max_s": 86400, "intg.report_min_group": 5, "intg.report_push": False, "intg.slo_uptime_pct": 99.0, "intg.slo_p95_ms": 2000}


def intg_provider(app) -> Provider:
    def datasets(p):
        t, u = p.tenant_id, p.user_id
        return [DataSet("portal_profile", "intg_profiles", "tenant_id=? AND user_id=?", [t, u], json_cols=("data",), erase="keep", keep_reason="The college portal is the source of your academic profile; ask the registrar to correct it there."),
                DataSet("notifications", "intg_notifications", "tenant_id=? AND user_id=?", [t, u], erase="delete"),
                DataSet("portal_record_cache", "intg_records_cache", "tenant_id=? AND user_id=?", [t, u], json_cols=("data",), erase="delete"),
                DataSet("sso_sessions", "intg_sso_sessions", "tenant_id=? AND user_id=?", [t, u], erase="delete")]
    return Provider("intg", "Portal integration", "What the college portal told SILAS about you, notifications sent to you, short-lived copies of your portal record and sign-in sessions.", datasets,
                    notes=["The portal profile contains only programme, level, intake, status and similar academic fields; identity numbers, phone numbers and dates of birth are never stored."], retention="Record copies: 2 minutes. Notifications: 180 days.")


def install_intg(app) -> None:
    for f in INTG_FEATURES:
        app.features.defaults.setdefault(f, True)
    for k, v in CONFIG_DEFAULTS.items():
        app.config.defaults.setdefault(k, v)
    tenant = app.settings.default_tenant
    hub = SimpleNamespace()
    hub.audit = CrossSystemAudit(app)
    hub.registry = ConnectorRegistry(app, hub.audit)
    hub.signing = SignedRequests(app, hub.registry)
    hub.sso = SsoManager(app, hub.audit)
    hub.versions = VersionManager(app)
    hub.outbox = Outbox(app, hub)
    hub.knowledge = app.knowledge
    hub.records = SimpleNamespace(store=app.ins.store, live_one=app.ins.store.live_one)
    sec = getattr(app, "sec", None)
    hub.sec_injection = (lambda text: sec.injection.scan(text, source="document")) if sec else (lambda text: None)
    hub.hold = (lambda t, src, ref, reason, scan: sec.isolation.hold(t, src, ref, reason, scan["verdict"], scan["findings"], None, None)) if sec else (lambda *a: None)
    hub.profiles = ProfileService(app, hub)
    hub.notify = Notifications(app, hub)
    hub.support = SupportBridge(app, hub)
    hub.student_records = StudentRecords(app, hub)
    hub.health = HealthMonitor(app, hub)
    hub.reporting = Reporting(app, hub)
    hub.webhooks = Webhooks(app, hub)
    hub.resources = ResourceService(app)
    hub.timetable = TimetableService(app)
    hub.control = SyncControl(app)
    hub.role_sync = RoleSync(app, hub)
    hub.engines = {"users": UserSync(app, hub), "student_profiles": ProfileSync(app, hub, "student"), "trainer_profiles": ProfileSync(app, hub, "trainer"), "staff_profiles": ProfileSync(app, hub, "staff"),
                   "roles": hub.role_sync, "courses": CourseSync(app, hub), "programmes": ProgrammeSync(app, hub), "calendar": CalendarSync(app, hub), "content": ContentSync(app, hub), "resources": ResourceSync(app, hub),
                   "timetable": TimetableSync(app, hub)}
    hub.outbox.on("support.ticket.create", lambda t, item, resp: hub.support.on_created(t, __import__("silas.core.util", fromlist=["jloads"]).jloads(item["payload"], {}).get("silas_ref"), str((resp or {}).get("id") or (resp or {}).get("ticket_id") or "")))
    hub.outbox.on("notification", lambda t, item, resp: app.db.execute("UPDATE intg_notifications SET status='sent', sent_at=? WHERE id=?", [now(), __import__("silas.core.util", fromlist=["jloads"]).jloads(item["payload"], {}).get("silas_id")]))
    app.intg = hub

    def outbox_job(job) -> dict:
        return hub.outbox.process(limit=100)

    def health_job(job) -> dict:
        return hub.health.check_all(tenant)

    def webhook_job(job) -> dict:
        return hub.webhooks.retry_failed()

    def nightly(job) -> dict:
        out = {"nonces_purged": hub.signing.purge_nonces(), "cache_purged": app.db.execute("DELETE FROM intg_records_cache WHERE expires_at<?", [now() - 86400]), "reports": hub.reporting.scheduled(tenant)}
        if app.config.get("intg.auto_sync", tenant, False):
            sysp = Principal(user_id="system:intg", tenant_id=tenant, role="admin")
            out["syncs"] = {}
            for name in ("users", "student_profiles", "trainer_profiles", "staff_profiles", "courses", "programmes", "calendar", "timetable"):
                try:
                    out["syncs"][name] = hub.engines[name].run(sysp, dry_run=False)["counts"]
                except Exception as exc:  # noqa: BLE001 - one failing sync must not stop the others
                    out["syncs"][name] = {"error": str(exc)[:100]}
        return out
    app.jobs.register("intg.outbox", outbox_job)
    app.jobs.register("intg.health", health_job)
    app.jobs.register("intg.webhooks", webhook_job)
    app.jobs.register("intg.nightly", nightly)
    app.scheduler.schedule("intg.outbox", "intg.outbox", 60, start_in=45)
    app.scheduler.schedule("intg.health", "intg.health", 300, start_in=120)
    app.scheduler.schedule("intg.webhooks", "intg.webhooks", 120, start_in=90)
    app.scheduler.schedule("intg.nightly", "intg.nightly", 86400, start_in=7200)

    def health() -> dict:
        s = hub.health.summary(tenant)
        return {"status": {"healthy": "healthy", "not_configured": "healthy"}.get(s["overall"], "degraded"), "overall": s["overall"], "connectors": len(s["connectors"])}
    app.health.register("intg", health)
