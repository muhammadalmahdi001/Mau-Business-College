"""Assembles the OPS subsystem and installs it into a SilasApp as ``app.ops``.

Background jobs: metrics, logs and a resource sample are flushed every minute; every node heartbeats and contests the scheduler lease every 15 seconds; alert rules are evaluated every minute; once a
day old metrics, logs, samples and dead nodes are removed.  With ``ops.leader_only_scheduler`` on, only the lease holder fires scheduled tasks.
"""
from __future__ import annotations

import os
import time
from types import SimpleNamespace

from ..core.privacy_hub import DataSet, Provider
from .alerts import AlertEngine, cond
from .deploy import Deployment
from .deps import Dependencies
from .loadtest import LoadTester
from .logs import CentralLog
from .metrics import MetricsCollector, ResourceSampler
from .migrate import MigrationAdmin
from .readiness import Readiness
from .recovery import Recovery
from .scaling import Scaling

OPS_FEATURES = tuple(f"ops.{n}" for n in ("monitoring", "logs", "alerts", "scaling", "dependencies", "migrations", "recovery", "deployment", "loadtest", "readiness"))
CONFIG_DEFAULTS = {"ops.leader_only_scheduler": False, "ops.shared_storage": False, "ops.on_call": "", "ops.required_modules": [], "ops.dr.contacts": {}, "ops.dr.key_escrow_recorded": False, "ops.dr.offsite_copy": False,
                   "ops.alert_rules_disabled": [], "ops.loadtest.max_users": 100, "ops.loadtest.max_duration_s": 300, "ops.loadtest.allowed_hosts": [], "ops.log_level": "INFO", "ops.retention.metrics_days": 14,
                   "ops.retention.logs_days": 30, "ops.retention.samples_days": 14, "ops.capture_logs": True}


def ops_provider(app) -> Provider:
    def datasets(p):
        u = p.user_id
        return [DataSet("operations_actions_i_took", "ops_migration_runs", "actor=?", [u], erase="keep", keep_reason="a record of who ran a database migration is an operational and security record"),
                DataSet("recovery_drills_i_started", "ops_dr_drills", "created_by=?", [u], drop_cols=("steps",), erase="keep", keep_reason="drill records show the organisation can recover and are kept with its operational records"),
                DataSet("alerts_i_acknowledged", "ops_alerts", "acknowledged_by=?", [u], drop_cols=("detail",), erase="keep", keep_reason="alert history is an operational record")]
    return Provider("ops", "Operations", "Database migrations, recovery drills and alerts you acted on.", datasets, notes=["Request metrics and logs contain no names; log lines have secrets removed before storage."],
                    retention="Metrics and logs: pruned by age (see ops.retention.*). Operational action records: kept with the organisation's records policy.")


def install_ops(app) -> None:
    for f in OPS_FEATURES:
        app.features.defaults.setdefault(f, True)
    for k, v in CONFIG_DEFAULTS.items():
        app.config.defaults.setdefault(k, v)
    tenant = app.settings.default_tenant
    scaling = Scaling(app, node_id=os.environ.get("SILAS_NODE_ID"), version=getattr(app, "version", None) or "dev")
    h = SimpleNamespace(scaling=scaling)
    h.metrics = MetricsCollector(app, scaling.node_id)
    h.resources = ResourceSampler(app, scaling.node_id, h.metrics)
    h.logs = CentralLog(app, scaling.node_id)
    app.ops = h
    h.alerts = AlertEngine(app, h)
    h.deps = Dependencies(app)
    adm = getattr(app, "adm", None)
    h.recovery = Recovery(app, getattr(adm, "backups", None))
    h.migrate = MigrationAdmin(app, scaling, getattr(getattr(app, "sec", None), "backups", None))
    h.deploy = Deployment(app)
    h.loadtest = LoadTester(app)
    h.readiness = Readiness(app, h)
    if app.config.get("ops.capture_logs", tenant, True):
        h.logs.install(level=str(app.config.get("ops.log_level", tenant, "INFO")))
    if app.config.get("ops.leader_only_scheduler", tenant, False):
        scaling.enable_leader_only_scheduling()
    _dep_cache = {"at": 0.0, "res": None}

    def dependency_rule():
        if time.time() - _dep_cache["at"] > 3600:
            _dep_cache.update(at=time.time(), res=h.deps.health(import_check=False))
        res = _dep_cache["res"]
        return [cond("packages", "high", problems=[f["problem"] for f in res["findings"] if f["severity"] == "high"][:5])] if res["verdict"] == "unhealthy" else []
    h.alerts.register("dependency_health", "An installed package no longer satisfies the manifests", dependency_rule)

    def node_rule():
        n = scaling.nodes()
        dead = [x for x in n["nodes"] if not x["alive"] and time.time() - x["heartbeat_at"] < 3600]
        return [cond(f"node {x['node_id']}", "high", silent_for_s=round(time.time() - x["heartbeat_at"])) for x in dead]
    h.alerts.register("node_down", "A node that was sending heartbeats has gone quiet", node_rule)

    def flush_job(job) -> dict:
        return {"metrics": h.metrics.flush(), "logs": h.logs.flush(), "sampled": bool(h.resources.sample())}

    def heartbeat_job(job) -> dict:
        scaling.heartbeat()
        return scaling.elect()

    def alerts_job(job) -> dict:
        return h.alerts.evaluate()

    def housekeeping_job(job) -> dict:
        cfg = lambda k, d: int(app.config.get(k, tenant, d))  # noqa: E731
        return {"metrics": h.metrics.prune(cfg("ops.retention.metrics_days", 14)), "logs": h.logs.prune(cfg("ops.retention.logs_days", 30)), "samples": h.resources.prune(cfg("ops.retention.samples_days", 14)),
                "nodes": scaling.prune_dead()}
    app.jobs.register("ops.flush", flush_job)
    app.jobs.register("ops.heartbeat", heartbeat_job)
    app.jobs.register("ops.alerts", alerts_job)
    app.jobs.register("ops.housekeeping", housekeeping_job)
    app.scheduler.schedule("ops.flush", "ops.flush", 60, start_in=45)
    app.scheduler.schedule("ops.heartbeat", "ops.heartbeat", 15, start_in=5)
    app.scheduler.schedule("ops.alerts", "ops.alerts", 60, start_in=90)
    app.scheduler.schedule("ops.housekeeping", "ops.housekeeping", 86400, start_in=7200)

    def health() -> dict:
        crit = len(h.alerts.list("open", "critical"))
        return {"status": "degraded" if crit else "healthy", "node": scaling.node_id, "open_critical_alerts": crit, "draining": scaling.draining, "inflight": h.metrics.inflight}
    app.health.register("ops", health)
