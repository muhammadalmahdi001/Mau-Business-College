"""Assembles the ADM subsystem and installs it into a SilasApp as ``app.adm``.

Background jobs: maintenance windows are started and ended every minute; the log burst check runs every five minutes; backups are checked (and taken when stale) once a day; reports are built when due
(weekly, monthly) once a day.  Nothing here changes data on its own except those four, and each leaves an audit entry.
"""
from __future__ import annotations

from types import SimpleNamespace

from ..core.privacy_hub import DataSet, Provider
from .aimodels import KeyAdmin, ModelConfig, ProviderAdmin
from .configuration import SystemConfiguration
from .content import FeedbackAdmin, KnowledgeAdmin, Moderation, PromptAdmin
from .dashboards import Dashboards
from .evaluation import Evaluations
from .modules import ModuleAdmin
from .operations import BackupAdmin, ConfigExport, MaintenanceAdmin, SystemLogs
from .registers import DependencyRegister, StatusRegister
from .reports import AdminReports
from .users import PermissionAdmin, RoleAdmin, UserAdmin

ADM_FEATURES = tuple(f"adm.{n}" for n in ("dashboards", "users", "roles", "models", "modules", "knowledge", "moderation", "feedback", "prompts", "evaluation", "logs", "backups", "maintenance", "registers", "config", "reports"))
CONFIG_DEFAULTS = {"adm.latency_slo_p95_ms": 8000, "adm.backup_rpo_hours": 26, "adm.backup_verify_days": 14, "adm.backup_auto": True, "adm.retention_daily": 7, "adm.retention_weekly": 4, "adm.retention_monthly": 12,
                   "adm.maint_min_notice_h": 24, "adm.maint_max_hours": 12, "adm.maint_notice_hours": 24, "adm.maint_notify_cap": 1000, "adm.maint_blackouts": [], "adm.reports_auto": True, "adm.reports_keep": 24,
                   "adm.register_path": "", "adm.log_burst_min": 5, "adm.log_burst_factor": 3.0}


def adm_provider(app) -> Provider:
    def datasets(p):
        t, u = p.tenant_id, p.user_id
        return [DataSet("moderation_reports_i_made", "adm_moderation", "tenant_id=? AND reporter_id=?", [t, u], erase="anonymise", anonymise={"reason": "[erased at the reporter's request]"},
                        keep_reason="the moderators' decision is kept; your wording is removed"),
                DataSet("moderation_reports_about_my_conversations", "adm_moderation", "tenant_id=? AND subject_user_id=?", [t, u], drop_cols=("note",), erase="keep", keep_reason="a decision about a reported conversation is an institutional record"),
                DataSet("who_read_my_conversations", "adm_conversation_views", "tenant_id=? AND conversation_id IN (SELECT id FROM conversations WHERE tenant_id=? AND user_id=?)", [t, t, u], erase="keep",
                        keep_reason="the record that a moderator read a conversation protects you and must not be erasable by the reader"),
                DataSet("administrator_notes_about_me", "adm_user_notes", "tenant_id=? AND user_id=?", [t, u], drop_cols=("author",), erase="keep", keep_reason="administrative notes are kept for account management; ask the registrar to review them")]
    return Provider("adm", "Administration", "Reports you made, decisions about reported conversations, who has read a reported conversation of yours, and administrator notes about your account.",
                    datasets, notes=["A moderator can read a reported conversation only with a written reason; each reading is listed here."], retention="Moderation records: kept with the institution's records policy.")


def install_adm(app) -> None:
    for f in ADM_FEATURES:
        app.features.defaults.setdefault(f, True)
    for k, v in CONFIG_DEFAULTS.items():
        app.config.defaults.setdefault(k, v)
    tenant = app.settings.default_tenant
    h = SimpleNamespace()
    h.modules = ModuleAdmin(app)
    h.backups = BackupAdmin(app)
    h.maintenance = MaintenanceAdmin(app, h.backups)
    app.adm = h                      # Dashboards.overview reads app.adm.modules / app.adm.maintenance
    h.dashboards = Dashboards(app)
    h.users, h.roles, h.permissions = UserAdmin(app), RoleAdmin(app), PermissionAdmin(app)
    h.providers, h.model_config, h.keys = ProviderAdmin(app), ModelConfig(app), KeyAdmin(app)
    h.knowledge, h.moderation, h.feedback, h.prompts = KnowledgeAdmin(app), Moderation(app), FeedbackAdmin(app), PromptAdmin(app)
    h.evaluations = Evaluations(app)
    h.logs = SystemLogs(app)
    h.configuration = SystemConfiguration(app)
    h.config = ConfigExport(app, h.modules, h.prompts, h.evaluations)
    h.status, h.deps = StatusRegister(app), DependencyRegister(app)
    h.reports = AdminReports(app, h)

    def maintenance_job(job) -> dict:
        return h.maintenance.tick()

    def logs_job(job) -> dict:
        return h.logs.watch(tenant)

    def backup_job(job) -> dict:
        return h.backups.nightly(tenant)

    def reports_job(job) -> dict:
        return h.reports.nightly(tenant)
    app.jobs.register("adm.maintenance", maintenance_job)
    app.jobs.register("adm.logs", logs_job)
    app.jobs.register("adm.backup", backup_job)
    app.jobs.register("adm.reports", reports_job)
    app.scheduler.schedule("adm.maintenance", "adm.maintenance", 60, start_in=30)
    app.scheduler.schedule("adm.logs", "adm.logs", 300, start_in=240)
    app.scheduler.schedule("adm.backup", "adm.backup", 86400, start_in=5400)
    app.scheduler.schedule("adm.reports", "adm.reports", 86400, start_in=10800)

    def health() -> dict:
        st = h.backups.status(tenant)
        window = h.maintenance.current(tenant)
        last = app.db.one("SELECT status FROM adm_backup_runs WHERE tenant_id=? ORDER BY started_at DESC LIMIT 1", [tenant])
        status = "degraded" if last and last["status"] == "failed" else "healthy"
        return {"status": status, "backups": st["verdict"], "maintenance_active": window is not None}
    app.health.register("adm", health)
