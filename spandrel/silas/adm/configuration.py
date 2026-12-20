"""ADM002 AI System Configuration.

The platform stores every runtime setting as a versioned key/value pair (ConfigManager).  This module is the administrator's safe way to read and change them:

* a *schema* for each known setting - type, range or allowed values, a description, the area it belongs to - built from the defaults the services register plus curated rules for the settings that matter
  most, so a typo or a value of the wrong kind is refused before it is saved (the store itself accepts anything);
* *effective values* with their source (built-in default, installation-wide, or this college's override), who last changed them and when;
* *safe change*: validation first, a dry run that shows the effect, a reason on every change, a second confirmation for security-sensitive keys, all-or-nothing batches, rollback to an earlier version;
* *consistency checks* across settings (a block threshold below the redact threshold, a notice window longer than the maximum, overrides that repeat the default, keys nothing reads).

Nothing here touches secrets: keys that look secret are refused, and values are never echoed into the audit trail beyond a short preview of non-sensitive settings.
"""
from __future__ import annotations

import json
import re

from ..core.db import now
from ..core.security import Principal
from ..core.util import jloads
from ..errors import Conflict, Forbidden, NotFound, ValidationError
from .common import bounded

SECRET_RX = re.compile(r"(secret|password|passwd|token|api[_-]?key|private[_-]?key|credential)", re.I)
SENSITIVE_RX = re.compile(r"^(sec\.|intg\.(allow_|sso_|sync_allow|role_sync)|web\.allow_private|ollama\.url|res\..*_url|.*allow_self_approval|platform\.)")
RESTART = re.compile(r"^(doc\.chunk_|web\.cache_max_mb)")
# curated rules: type, bounds / choices, description.  Everything else gets a type inferred from its default.
RULES: dict[str, dict] = {
    "adm.latency_slo_p95_ms": {"type": "int", "min": 100, "max": 120000, "desc": "Target for the slowest 5% of AI answers, in milliseconds"},
    "adm.backup_rpo_hours": {"type": "int", "min": 1, "max": 720, "desc": "How old the newest backup may be before backups are reported at risk"},
    "adm.backup_verify_days": {"type": "int", "min": 1, "max": 365, "desc": "Days allowed between verified backups"},
    "adm.backup_auto": {"type": "bool", "desc": "Take a backup automatically when the newest one is too old"},
    "adm.maint_min_notice_h": {"type": "number", "min": 1, "max": 336, "desc": "Notice required before planned full maintenance, in hours"},
    "adm.maint_max_hours": {"type": "number", "min": 0.25, "max": 72, "desc": "Longest allowed planned maintenance window, in hours"},
    "adm.maint_notice_hours": {"type": "number", "min": 1, "max": 336, "desc": "How long before a window users are notified, in hours"},
    "adm.maint_notify_cap": {"type": "int", "min": 0, "max": 100000, "desc": "Most people notified about one maintenance window"},
    "adm.reports_keep": {"type": "int", "min": 1, "max": 500, "desc": "Stored administration reports kept per kind"},
    "adm.log_burst_min": {"type": "int", "min": 1, "max": 10000, "desc": "Fewest recent problems that can count as an error burst"},
    "adm.log_burst_factor": {"type": "number", "min": 1.5, "max": 100, "desc": "How many times the usual rate counts as a burst"},
    "models.monthly_budget": {"type": "number", "min": 0, "max": 10_000_000, "desc": "Monthly AI spend budget (0 means no budget)"},
    "sec.output_mode": {"type": "str", "choices": ["redact", "block", "warn"], "desc": "What happens when an answer contains protected data"},
    "sec.prompt_retention_days": {"type": "int", "min": 1, "max": 3650, "desc": "Days prompt history is kept"},
    "sec.breach_notify_hours": {"type": "int", "min": 1, "max": 720, "desc": "Hours allowed to notify after a confirmed breach"},
    "sec.deletion_due_days": {"type": "int", "min": 1, "max": 365, "desc": "Days allowed to complete an erasure request"},
    "agt.on_reject": {"type": "str", "choices": ["continue", "stop"], "desc": "What an agent does when a person rejects its step"},
    "agt.approval_role": {"type": "str", "choices": ["trainer", "staff", "registrar", "admin"], "desc": "Lowest role that may approve agent steps"},
    "intg.role_sync_max_role": {"type": "str", "choices": ["student", "trainer", "staff", "registrar"], "desc": "Highest role the portal may assign automatically"},
    "intg.slo_uptime_pct": {"type": "number", "min": 50, "max": 100, "desc": "Uptime target for portal connections, percent"},
    "web.domain_mode": {"type": "str", "choices": ["denylist", "allowlist"], "desc": "Whether web access blocks listed domains or allows only listed ones"},
    "web.offline_mode": {"type": "str", "choices": ["auto", "on", "off"], "desc": "Use only stored web pages (on), never (off), or only when offline (auto)"},
    "web.security_block_risk": {"type": "number", "min": 0, "max": 1, "desc": "Risk score at which fetched web content is blocked"},
    "web.security_redact_risk": {"type": "number", "min": 0, "max": 1, "desc": "Risk score at which fetched web content is redacted"},
    "ins.faq_match_threshold": {"type": "number", "min": 0.3, "max": 1, "desc": "Similarity needed to answer from an FAQ"},
    "ins.moderation_percent": {"type": "number", "min": 0, "max": 100, "desc": "Share of assistant answers sampled for quality review"},
    "edu.integrity.similarity_threshold": {"type": "number", "min": 0.1, "max": 1, "desc": "Similarity above which work is flagged for integrity review"},
    "doc.chunk_chars": {"type": "int", "min": 200, "max": 8000, "desc": "Characters per knowledge chunk"},
    "doc.chunk_overlap": {"type": "int", "min": 0, "max": 2000, "desc": "Characters repeated between neighbouring chunks"},
    "doc.max_bytes": {"type": "int", "min": 1024, "max": 524_288_000, "desc": "Largest document that can be uploaded, in bytes"},
}
CONSISTENCY = (
    ("web.security_redact_risk", "<", "web.security_block_risk", "the redact threshold should be below the block threshold or redaction never happens"),
    ("doc.chunk_overlap", "<", "doc.chunk_chars", "chunk overlap must be smaller than the chunk size"),
    ("adm.maint_notice_hours", ">=", "adm.maint_min_notice_h", "users are told about maintenance later than the minimum notice, so people may get less notice than the rule promises"),
)


def _secret_keys(value, path: str = "") -> list[str]:
    """Names of fields, at any depth, that look like secrets and hold a value."""
    found: list[str] = []
    if isinstance(value, dict):
        for k, v in value.items():
            if SECRET_RX.search(str(k)) and v not in (None, "", False, 0, [], {}):
                found.append(f"{path}.{k}".lstrip("."))
            found += _secret_keys(v, f"{path}.{k}")
    elif isinstance(value, list):
        for i, v in enumerate(value):
            found += _secret_keys(v, f"{path}[{i}]")
    return found


def _kind(value) -> str:
    return "bool" if isinstance(value, bool) else "int" if isinstance(value, int) else "number" if isinstance(value, float) else "list" if isinstance(value, list) else "dict" if isinstance(value, dict) else "str"


class SystemConfiguration:
    """ADM002."""

    def __init__(self, app):
        self.app = app
        self.db = app.db

    # ------------------------------------------------------------------ schema
    def schema(self) -> dict[str, dict]:
        out: dict[str, dict] = {}
        for key, default in self.app.config.defaults.items():
            rule = RULES.get(key, {})
            kind = rule.get("type") or _kind(default)
            out[key] = {"key": key, "area": key.split(".")[0], "type": kind, "default": default, "description": rule.get("desc", ""), "min": rule.get("min"), "max": rule.get("max"), "choices": rule.get("choices"),
                        "sensitive": bool(SENSITIVE_RX.match(key)), "restart_required": bool(RESTART.match(key))}
        for key, rule in RULES.items():
            out.setdefault(key, {"key": key, "area": key.split(".")[0], "type": rule["type"], "default": None, "description": rule.get("desc", ""), "min": rule.get("min"), "max": rule.get("max"),
                                 "choices": rule.get("choices"), "sensitive": bool(SENSITIVE_RX.match(key)), "restart_required": False})
        return out

    def validate(self, key: str, value) -> dict:
        """Returns the cleaned value or raises ValidationError saying exactly what is wrong."""
        if SECRET_RX.search(key):
            raise ValidationError("secret values are not stored in configuration; use the key or secret stores")
        sch = self.schema().get(key)
        if isinstance(value, (list, dict)) and key.split(".")[-1] != "sso_secrets":
            leaked = _secret_keys(value)
            if leaked:
                raise ValidationError(f"{key} contains secret-looking fields {leaked[:5]}; secrets are not stored in configuration")
        if sch is None:
            if key.startswith("custom."):
                return {"key": key, "value": value, "schema": None}
            raise ValidationError(f"'{key}' is not a known setting (custom settings must start with 'custom.')", detail={"did_you_mean": self._close(key)})
        kind = sch["type"]
        if kind == "bool":
            if not isinstance(value, bool):
                raise ValidationError(f"{key} must be true or false")
        elif kind in ("int", "number"):
            if isinstance(value, bool) or not isinstance(value, (int, float)) or (kind == "int" and (isinstance(value, float) and not value.is_integer())):
                raise ValidationError(f"{key} must be {'a whole number' if kind == 'int' else 'a number'}")
            value = int(value) if kind == "int" else value
            if sch["min"] is not None and value < sch["min"]:
                raise ValidationError(f"{key} must be at least {sch['min']}")
            if sch["max"] is not None and value > sch["max"]:
                raise ValidationError(f"{key} must be at most {sch['max']}")
        elif kind == "str":
            if not isinstance(value, str):
                raise ValidationError(f"{key} must be text")
            if sch["choices"] and value not in sch["choices"]:
                raise ValidationError(f"{key} must be one of {sch['choices']}")
            if len(value) > 2000:
                raise ValidationError(f"{key} is too long")
        elif kind == "list" and not isinstance(value, list):
            raise ValidationError(f"{key} must be a list")
        elif kind == "dict" and not isinstance(value, dict):
            raise ValidationError(f"{key} must be an object")
        if kind in ("list", "dict") and len(json.dumps(value)) > 20000:
            raise ValidationError(f"{key} is too large")
        return {"key": key, "value": value, "schema": sch}

    def _close(self, key: str) -> list[str]:
        import difflib
        return difflib.get_close_matches(key, list(self.schema()), n=3, cutoff=0.6)

    # ------------------------------------------------------------------ reading
    def _entry(self, tenant: str, key: str, sch: dict) -> dict:
        row = self.db.one("SELECT value, version, actor, reason, created_at, tenant_id FROM config_versions WHERE tenant_id IN (?, '*') AND key=? ORDER BY CASE WHEN tenant_id=? THEN 0 ELSE 1 END, version DESC LIMIT 1", [tenant, key, tenant])
        effective = self.app.config.get(key, tenant, sch["default"])
        source = "default" if row is None else "college override" if row["tenant_id"] == tenant and tenant != "*" else "installation-wide"
        return {**{k: sch[k] for k in ("key", "area", "type", "description", "sensitive", "restart_required", "choices", "min", "max")}, "value": effective, "default": sch["default"], "source": source,
                "version": row["version"] if row else None, "changed_by": row["actor"] if row else None, "changed_at": row["created_at"] if row else None, "reason": row["reason"] if row else None,
                "is_default": effective == sch["default"]}

    def list(self, tenant: str, *, area: str | None = None, q: str | None = None, changed_only: bool = False, sensitive: bool | None = None, limit: int = 200, offset: int = 0) -> dict:
        items = []
        for key, sch in sorted(self.schema().items()):
            if area and sch["area"] != area:
                continue
            if q and q.lower() not in key.lower() and q.lower() not in sch["description"].lower():
                continue
            if sensitive is not None and sch["sensitive"] != sensitive:
                continue
            e = self._entry(tenant, key, sch)
            if changed_only and e["source"] == "default":
                continue
            items.append(e)
        areas: dict[str, int] = {}
        for sch in self.schema().values():
            areas[sch["area"]] = areas.get(sch["area"], 0) + 1
        limit = bounded(limit, 1, 500)
        return {"total": len(items), "settings": items[max(0, offset):max(0, offset) + limit], "areas": dict(sorted(areas.items())), "changed": sum(1 for s in items if s["source"] != "default")}

    def get(self, tenant: str, key: str) -> dict:
        sch = self.schema().get(key)
        if sch is None:
            custom = self.db.one("SELECT 1 FROM config_versions WHERE tenant_id IN (?, '*') AND key=?", [tenant, key]) if key.startswith("custom.") else None
            if not custom:
                raise NotFound(f"'{key}' is not a known setting", detail={"did_you_mean": self._close(key)})
            sch = {"key": key, "area": "custom", "type": _kind(self.app.config.get(key, tenant)), "default": None, "description": "", "min": None, "max": None, "choices": None, "sensitive": False, "restart_required": False}
        return {**self._entry(tenant, key, sch), "history": self.history(tenant, key, 10)}

    def history(self, tenant: str, key: str, limit: int = 50) -> list[dict]:
        rows = self.app.config.history(key, tenant)[:bounded(limit, 1, 200)]
        sensitive = bool(SENSITIVE_RX.match(key))
        for r in rows:
            r["value_preview"] = "(hidden: security-sensitive)" if sensitive else json.dumps(r.pop("value"))[:120]
            r.pop("value", None)
        return rows

    def recent_changes(self, tenant: str, days: int = 14, limit: int = 100) -> list[dict]:
        rows = self.db.query("SELECT key, version, actor, reason, created_at, tenant_id FROM config_versions WHERE tenant_id IN (?, '*') AND created_at>=? ORDER BY created_at DESC LIMIT ?",
                             [tenant, now() - bounded(days, 1, 365) * 86400, bounded(limit, 1, 500)])
        for r in rows:
            r["sensitive"] = bool(SENSITIVE_RX.match(r["key"]))
        return rows

    # ------------------------------------------------------------------ changing
    def preview(self, tenant: str, key: str, value) -> dict:
        v = self.validate(key, value)
        current = self.app.config.get(key, tenant, (v["schema"] or {}).get("default"))
        issues = self._cross_check(tenant, {key: v["value"]})
        return {"key": key, "current": current, "new": v["value"], "changes": current != v["value"], "sensitive": bool((v["schema"] or {}).get("sensitive")), "restart_required": bool((v["schema"] or {}).get("restart_required")),
                "conflicts_with_other_settings": issues}

    def _cross_check(self, tenant: str, pending: dict) -> list[str]:
        problems = []
        for left, op, right, why in CONSISTENCY:
            if left not in pending and right not in pending:
                continue
            a = pending.get(left, self.app.config.get(left, tenant))
            b = pending.get(right, self.app.config.get(right, tenant))
            if a is None or b is None:
                continue
            ok = a < b if op == "<" else a >= b if op == ">=" else True
            if not ok:
                problems.append(f"{left} ({a}) {'should be below' if op == '<' else 'should be at least'} {right} ({b}): {why}")
        return problems

    def set(self, p: Principal, key: str, value, reason: str, *, confirm: bool = False, force_inconsistent: bool = False) -> dict:
        if len((reason or "").strip()) < 8:
            raise ValidationError("a reason of at least 8 characters is required")
        v = self.validate(key, value)
        sch = v["schema"] or {}
        if sch.get("sensitive"):
            if p.role != "admin":
                raise Forbidden("only an administrator can change security-sensitive settings")
            if not confirm:
                raise Conflict("this is a security-sensitive setting; repeat the request with confirm=true to proceed", detail={"setting": key, "current_hidden": True})
        current = self.app.config.get(key, p.tenant_id, sch.get("default"))
        if current == v["value"]:
            return {"key": key, "changed": False, "message": "the setting already has this value"}
        problems = self._cross_check(p.tenant_id, {key: v["value"]})
        if problems and not force_inconsistent:
            raise Conflict("the change would make settings inconsistent", detail={"problems": problems, "hint": "change the related setting first, or pass force_inconsistent=true"})
        ver = self.app.config.set(key, v["value"], tenant_id=p.tenant_id, actor=p.user_id, reason=reason[:300])
        preview = "(hidden)" if sch.get("sensitive") else json.dumps(v["value"])[:80]
        self.app.audit.record("adm.config.set", actor=p.user_id, tenant_id=p.tenant_id, target=key, detail={"version": ver, "sensitive": bool(sch.get("sensitive")), "new": preview, "reason": reason[:100]})
        return {"key": key, "changed": True, "version": ver, "restart_required": bool(sch.get("restart_required")), "warnings": problems}

    def apply_batch(self, p: Principal, changes: dict, reason: str, *, confirm: bool = False) -> dict:
        """All or nothing: every value is validated and cross-checked together before anything is written."""
        if not isinstance(changes, dict) or not changes:
            raise ValidationError("give at least one setting to change")
        if len(changes) > 50:
            raise ValidationError("change at most 50 settings at once")
        if len((reason or "").strip()) < 8:
            raise ValidationError("a reason of at least 8 characters is required")
        errors: dict[str, str] = {}
        clean: dict = {}
        sensitive = []
        for key, value in changes.items():
            try:
                v = self.validate(key, value)
                clean[key] = v["value"]
                if (v["schema"] or {}).get("sensitive"):
                    sensitive.append(key)
            except ValidationError as exc:
                errors[key] = exc.message
        if errors:
            raise ValidationError("some settings are not valid; nothing was changed", detail={"errors": errors})
        if sensitive:
            if p.role != "admin":
                raise Forbidden("only an administrator can change security-sensitive settings", detail={"settings": sensitive})
            if not confirm:
                raise Conflict("the batch includes security-sensitive settings; repeat with confirm=true", detail={"settings": sensitive})
        problems = self._cross_check(p.tenant_id, clean)
        if problems:
            raise Conflict("the combined changes would make settings inconsistent", detail={"problems": problems})
        applied = []
        for key, value in clean.items():
            if self.app.config.get(key, p.tenant_id, (self.schema().get(key) or {}).get("default")) == value:
                continue
            applied.append({"key": key, "version": self.app.config.set(key, value, tenant_id=p.tenant_id, actor=p.user_id, reason=reason[:300])})
        self.app.audit.record("adm.config.batch", actor=p.user_id, tenant_id=p.tenant_id, detail={"keys": sorted(clean)[:30], "applied": len(applied), "sensitive": sensitive})
        return {"applied": applied, "unchanged": sorted(set(clean) - {a["key"] for a in applied})}

    def reset(self, p: Principal, key: str, reason: str, *, confirm: bool = False) -> dict:
        sch = self.schema().get(key)
        if sch is None or "default" not in sch or sch["default"] is None and key not in self.app.config.defaults:
            raise NotFound(f"'{key}' has no built-in default to return to")
        return self.set(p, key, sch["default"], f"reset to default: {reason}", confirm=confirm)

    def rollback(self, p: Principal, key: str, to_version: int, reason: str, *, confirm: bool = False) -> dict:
        if len((reason or "").strip()) < 8:
            raise ValidationError("a reason of at least 8 characters is required")
        hist = self.app.config.history(key, p.tenant_id)
        target = next((h for h in hist if h["version"] == int(to_version)), None)
        if target is None:
            raise NotFound(f"no version {to_version} of {key} for this college")
        return self.set(p, key, target["value"], f"rollback to v{to_version}: {reason}", confirm=confirm)

    def diff(self, tenant: str, key: str, v1: int, v2: int) -> dict:
        if SENSITIVE_RX.match(key):
            raise Forbidden("values of security-sensitive settings are not shown; see who changed them in the history")
        return {"key": key, "from": v1, "to": v2, **self.app.config.diff(key, int(v1), int(v2), tenant)}

    # ------------------------------------------------------------------ health of the configuration
    def problems(self, tenant: str) -> dict:
        schema = self.schema()
        findings: list[dict] = []
        rows = self.db.query("SELECT DISTINCT key FROM config_versions WHERE tenant_id IN (?, '*')", [tenant])
        for r in rows:
            key = r["key"]
            if key not in schema and not key.startswith("custom."):
                findings.append({"severity": "low", "key": key, "problem": "stored but not a known setting; it may be a typo or left over from an older release", "did_you_mean": self._close(key)})
                continue
            if key in schema:
                value = self.app.config.get(key, tenant)
                try:
                    self.validate(key, value)
                except ValidationError as exc:
                    findings.append({"severity": "high", "key": key, "problem": f"the stored value is no longer valid: {exc.message}"})
                    continue
                if value == schema[key]["default"] and self.db.scalar("SELECT COUNT(*) FROM config_versions WHERE tenant_id=? AND key=?", [tenant, key], default=0):
                    findings.append({"severity": "info", "key": key, "problem": "the college override repeats the built-in default"})
        for left, op, right, why in CONSISTENCY:
            a, b = self.app.config.get(left, tenant), self.app.config.get(right, tenant)
            if a is not None and b is not None and not (a < b if op == "<" else a >= b):
                findings.append({"severity": "medium", "key": left, "problem": f"{left} ({a}) {'should be below' if op == '<' else 'should be at least'} {right} ({b}): {why}"})
        if self.app.config.get("sec.output_mode", tenant) == "warn":
            findings.append({"severity": "medium", "key": "sec.output_mode", "problem": "answers containing protected data are only warned about, not redacted or blocked"})
        if self.app.config.get("sec.allow_unredacted_restricted", tenant):
            findings.append({"severity": "high", "key": "sec.allow_unredacted_restricted", "problem": "restricted data may reach models unredacted"})
        for key in ("sec.allow_self_approval", "ins.allow_self_approval", "agt.allow_self_approval"):
            if self.app.config.get(key, tenant):
                findings.append({"severity": "medium", "key": key, "problem": "people may approve their own work, which removes the second pair of eyes"})
        if self.app.config.get("intg.sso_allow_admin", tenant):
            findings.append({"severity": "high", "key": "intg.sso_allow_admin", "problem": "the portal can sign people in as administrators"})
        if self.app.settings.environment == "production" and self.app.config.get("intg.allow_loopback", tenant):
            findings.append({"severity": "high", "key": "intg.allow_loopback", "problem": "connectors may call this server itself, which is only for testing"})
        rank = {"high": 0, "medium": 1, "low": 2, "info": 3}
        findings.sort(key=lambda f: (rank[f["severity"]], f["key"]))
        return {"findings": findings, "total": len(findings), "serious": sum(1 for f in findings if f["severity"] in ("high", "medium")), "checked_keys": len(schema)}
