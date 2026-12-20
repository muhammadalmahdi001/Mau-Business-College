"""Assembles the SEC subsystem and installs it into a SilasApp as ``app.sec``.

Background work: one scan every five minutes (activity monitor, token revocation clean-up) and one nightly maintenance job (retention policies, prompt purge, overdue erasure and breach
notifications, secrets due, expired oversight items).  The agent engine's tool gate is connected here so every agent tool call passes ``ToolGuard``.
"""
from __future__ import annotations

import dataclasses
from types import SimpleNamespace

from ..core.privacy_hub import DataSet, Provider
from .auditing import ActivityMonitor, AuditService, PromptLog
from .authn import Authenticator
from .compliance import BackupSecurity, ComplianceReporter
from .detect import ADMISSION_DEFAULT, ClassificationService, SensitiveScanner
from .governance import GovernanceRegister, OversightControls
from .guard import OutputValidator, ToolGuard
from .incidents import IncidentService
from .injection import ContentIsolation, DocumentScanner, InjectionDetector
from .isolation import IsolationPolicy, TenantIsolationTester
from .policy import ProviderControls, UsagePolicies
from .protect import PersonalDataProtection
from .rbac import AccessControl
from .retention import ConsentManager, DeletionWorkflow, RetentionService
from .secrets import KeyRing, SecretVault
from .securitytest import SecurityTests

SEC_FEATURES = tuple(f"sec.{n}" for n in ("authn", "rbac", "isolation", "classification", "detection", "protection", "injection", "documents", "output", "tools", "secrets", "audit", "monitoring", "retention", "deletion",
                                          "consent", "policies", "providers", "incidents", "testing", "compliance", "prompts", "backups", "governance", "oversight"))
CONFIG_DEFAULTS = {"sec.output_mode": "redact", "sec.output_allowed_domains": [], "sec.tools_default_deny": False, "sec.tools_write_needs_approval": False, "sec.prompt_logging": True, "sec.prompt_retention_days": 90, "sec.allow_self_approval": False,
                   "sec.breach_notify_hours": 72, "sec.deletion_due_days": 30, "sec.spike_min_requests": 60, "sec.denied_burst": 5, "sec.injection_burst": 5, "sec.export_burst": 5, "sec.admission_number_pattern": ADMISSION_DEFAULT,
                   "sec.dpo_contact": "", "sec.odpc_registration": "", "sec.allow_unredacted_restricted": False}


def sec_provider(app) -> Provider:
    def datasets(p):
        t, u = p.tenant_id, p.user_id
        return [DataSet("consents", "sec_consents", "tenant_id=? AND user_id=?", [t, u], json_cols=("evidence",), erase="keep", keep_reason="Consent records are kept as proof of what you agreed to and when."),
                DataSet("policy_acceptances", "sec_policy_acceptances", "tenant_id=? AND user_id=?", [t, u], erase="keep", keep_reason="Acceptance records show which AI usage policy you accepted."),
                DataSet("prompt_log", "sec_prompt_log", "tenant_id=? AND user_id=?", [t, u], json_cols=("flags",), drop_cols=("prompt_ct", "response_ct"), erase="delete"),
                DataSet("login_attempts", "sec_login_attempts", "tenant_id=? AND subject=?", [t, u], erase="delete")]
    return Provider("sec", "Security records", "Your consents, policy acceptances, logged prompts (metadata only) and sign-in attempts.", datasets,
                    notes=["Prompt text is stored encrypted and is not exported; the export lists when each prompt was logged, its module and detection flags.", "Security alerts and incidents about the platform are not personal data sets."],
                    retention="Prompts: 90 days by default. Consents and acceptances: kept as legal proof.")


def install_sec(app) -> None:
    for f in SEC_FEATURES:
        app.features.defaults.setdefault(f, True)
    for k, v in CONFIG_DEFAULTS.items():
        app.config.defaults.setdefault(k, v)
    tenant = app.settings.default_tenant
    salt = app.settings.secret_key or "silas"
    scanner = SensitiveScanner(app.config.get("sec.admission_number_pattern", tenant, ADMISSION_DEFAULT), salt)
    sec = SimpleNamespace(scanner=scanner)
    sec.classification = ClassificationService(app, scanner)
    sec.protection = PersonalDataProtection(app, scanner)
    sec.injection = InjectionDetector(app)
    sec.isolation = ContentIsolation(app, sec.injection)
    sec.documents = DocumentScanner(app, sec.injection, sec.isolation)
    sec.output = OutputValidator(app, scanner)
    sec.tools = ToolGuard(app, sec.injection, scanner)
    sec.keyring = KeyRing(app)
    sec.vault = SecretVault(app, sec.keyring)
    sec.audit = AuditService(app)
    sec.prompts = PromptLog(app, sec.keyring, scanner)
    sec.monitor = ActivityMonitor(app)
    sec.rbac = AccessControl(app)
    sec.access = IsolationPolicy(app)
    sec.tenant_tests = TenantIsolationTester(app)
    sec.retention = RetentionService(app)
    sec.deletions = DeletionWorkflow(app, sec.retention)
    sec.consent = ConsentManager(app)
    sec.policies = UsagePolicies(app)
    sec.providers = ProviderControls(app, scanner)
    sec.incidents = IncidentService(app)
    sec.governance = GovernanceRegister(app)
    sec.oversight = OversightControls(app)
    sec.backups = BackupSecurity(app, sec.keyring)
    sec.tests = SecurityTests(app, sec)
    sec.compliance = ComplianceReporter(app, sec)
    sec.authn = Authenticator(app)
    app.sec = sec
    try:
        sec.consent.seed(tenant)
        sec.oversight.seed(tenant)
    except Exception:  # noqa: BLE001 - seeding must not stop the platform starting (tenant may not exist yet in a bare test database)
        pass

    def scan_job(job) -> dict:
        return {"monitor": sec.monitor.scan(tenant), "revocations_purged": sec.authn.purge_revocations()}

    def nightly(job) -> dict:
        out = {"retention": sec.retention.run(tenant, actor="system")["total_rows"], "prompts_purged": sec.prompts.purge(), "oversight_expired": sec.oversight.expire_overdue(tenant)}
        for d in sec.deletions.overdue(tenant):
            sec.monitor.raise_alert(tenant, "erasure_overdue", "high", d["subject_user_id"], {"request": d["id"]}, fingerprint=f"erasure:{d['id']}")
        for i in sec.incidents.notify_overdue(tenant, 12):
            sec.monitor.raise_alert(tenant, "breach_notification_due", "critical", i["ref"], {"notify_by": i["notify_by"]}, fingerprint=f"notify:{i['ref']}")
        due = sec.vault.due(tenant)
        for name in due["rotation_due"] + due["expired"]:
            sec.monitor.raise_alert(tenant, "secret_rotation_due", "medium", name, {}, fingerprint=f"secret:{name}")
        return out
    app.jobs.register("sec.scan", scan_job)
    app.jobs.register("sec.nightly", nightly)
    app.scheduler.schedule("sec.scan", "sec.scan", 300, start_in=240)
    app.scheduler.schedule("sec.nightly", "sec.nightly", 86400, start_in=5400)

    def health() -> dict:
        d = sec.monitor.dashboard(tenant)
        return {"status": "degraded" if d["posture"] == "attention" else "healthy", "open_alerts": d["open_total"], "posture": d["posture"]}
    app.health.register("sec", health)

    agt = getattr(app, "agt", None)
    if agt is not None and getattr(agt, "invoker", None) is not None:
        _wire_tool_gate(app, agt.invoker, sec)


def _wire_tool_gate(app, invoker, sec) -> None:
    """Every agent tool call passes ToolGuard.  A 'needs approval' decision turns the tool into one that requires approval for this call only."""
    original = invoker.check

    def guarded(ctx, name, args, *, approved=False, agent_requires=None):
        tool = original(ctx, name, args, approved=approved, agent_requires=agent_requires)
        run = ctx.run
        tainted = bool(getattr(run, "tainted", False) or getattr(run, "saw_untrusted", False))
        res = sec.tools.enforce(ctx.principal, name, args if isinstance(args, dict) else {}, side_effect=tool.side_effect, permission=tool.permission, tainted=tainted, approved=approved)
        if res["decision"] == "needs_approval" and not tool.requires_approval:
            return dataclasses.replace(tool, requires_approval=True)
        return tool
    invoker.check = guarded
