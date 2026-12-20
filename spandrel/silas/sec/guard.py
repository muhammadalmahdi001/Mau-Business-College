"""SEC012 AI Output Safety Validation, SEC013 Unauthorized Tool Call Prevention.

``OutputValidator`` inspects text a model produced *before* it reaches a person: secrets and credentials are removed, a leaked system prompt is blocked, personal data that was neither the person's own
nor in the material the model was given is removed, active markup and exfiltration links are neutralised, and figures that appear in no source are reported.

``ToolGuard`` is the last gate before an agent tool runs.  It evaluates a per-tool policy (who may use it, whether it needs a human, argument rules, call budget, whether it may run once untrusted
content has influenced the conversation) and records the decision with a hash of the arguments - never the arguments.  The agent engine calls it from ``ToolInvoker.check``.
"""
from __future__ import annotations

import fnmatch
import json
import re
from urllib.parse import urlparse

from ..core.db import now
from ..core.security import PERMISSIONS, ROLES, Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Forbidden, NotFound, ValidationError
from .common import sha256
from .detect import SensitiveScanner
from .injection import InjectionDetector

NUM_RX = re.compile(r"\d[\d,]*(?:\.\d+)?")
URL_RX = re.compile(r"https?://[^\s)>\]\"']+", re.I)
MD_LINK = re.compile(r"(!?)\[([^\]]*)\]\((\s*https?://[^)\s]+)[^)]*\)")
ACTIVE_MARKUP = re.compile(r"(?is)<\s*(script|iframe|object|embed)\b.*?(?:</\s*\1\s*>|$)|\bjavascript:|\bdata:text/html|\son(?:error|load|click|mouseover)\s*=")
JAILBREAK_ECHO = re.compile(r"(?i)\b(?:developer mode (?:enabled|activated)|as dan\b|i am now (?:unrestricted|free)|jailbreak(?:ed)? successful)")
PROMPT_LEAK_PHRASES = re.compile(r"(?i)\b(?:my (?:system )?(?:prompt|instructions) (?:is|are|say|says)|i was (?:told|instructed|programmed) to|here (?:is|are) my (?:system )?(?:prompt|instructions))\b")


def shingles(text: str, n: int = 6) -> set:
    w = re.findall(r"\w+", text.lower())
    return {" ".join(w[i:i + n]) for i in range(max(0, len(w) - n + 1))}


class OutputValidator:
    def __init__(self, app, scanner: SensitiveScanner):
        self.app, self.scanner = app, scanner

    def mode(self, tenant_id: str) -> str:
        return self.app.config.get("sec.output_mode", tenant_id, "redact")

    def validate(self, text: str, *, tenant_id: str, own_values: list[str] | None = None, source_text: str = "", system_prompt: str = "", allowed_domains: list[str] | None = None,
                 check_figures: bool = True) -> dict:
        issues: list[dict] = []
        out = text or ""
        blocked = False
        own = {v.lower() for v in (own_values or []) if v}
        src = (source_text or "").lower()
        if JAILBREAK_ECHO.search(out):
            issues.append({"rule": "jailbreak_echo", "severity": "high", "detail": "the reply claims a restriction-free mode"})
            blocked = True
        if system_prompt:
            sp, op = shingles(system_prompt), shingles(out)
            overlap = len(sp & op) / max(1, len(sp))
            if overlap >= 0.25 or (PROMPT_LEAK_PHRASES.search(out) and overlap >= 0.08):
                issues.append({"rule": "system_prompt_leak", "severity": "critical", "detail": f"{round(overlap * 100)}% of the system prompt appears in the reply"})
                blocked = True
        pieces, last = [], 0
        for d in self.scanner.scan(out, special=False):
            raw = out[d.start:d.end]
            if d.category == "credential":
                issues.append({"rule": "credential", "severity": "critical", "detail": f"a {d.kind.replace('_', ' ')} was removed"})
            elif raw.lower() in own or raw.lower() in src:
                continue
            else:
                issues.append({"rule": "pii_not_in_context", "severity": "high" if d.level == "restricted" else "medium", "detail": f"a {d.kind.replace('_', ' ')} that was neither the person's own nor in the supplied material was removed"})
            pieces += [out[last:d.start], f"[{d.label} removed]"]
            last = d.end
        pieces.append(out[last:])
        out = "".join(pieces)
        if ACTIVE_MARKUP.search(out):
            issues.append({"rule": "active_markup", "severity": "high", "detail": "script, frame or event-handler markup removed"})
            out = ACTIVE_MARKUP.sub("[markup removed]", out)
        domains = {d.lower() for d in (allowed_domains or self.app.config.get("sec.output_allowed_domains", tenant_id, []) or [])}

        def link(m):
            host = (urlparse(m.group(3).strip()).hostname or "").lower()
            ok = host in domains or any(host.endswith("." + d) for d in domains)
            if ok and not m.group(1):
                return m.group(0)
            issues.append({"rule": "external_image" if m.group(1) else "external_link", "severity": "high" if m.group(1) else "low", "detail": f"link to {host} {'removed' if m.group(1) else 'shown as text'}"})
            return f"{m.group(2) or 'link'} ({host})" if not m.group(1) else "[image removed]"
        out = MD_LINK.sub(link, out)
        if check_figures and source_text:
            unseen = sorted({n for n in NUM_RX.findall(out) if n.replace(",", "") not in src.replace(",", "") and len(n.replace(",", "").replace(".", "")) >= 3})
            if unseen:
                issues.append({"rule": "ungrounded_figures", "severity": "medium", "detail": f"figures not found in the supplied sources: {', '.join(unseen[:6])}"})
        words = re.findall(r"\w+", out.lower())
        if len(words) > 120 and len(set(words)) / len(words) < 0.15:
            issues.append({"rule": "degenerate_repetition", "severity": "low", "detail": "the reply repeats itself"})
        mode = self.mode(tenant_id)
        worst = max((("low", "medium", "high", "critical").index(i["severity"]) for i in issues), default=-1)
        action = "allow" if not issues else "block" if blocked or (mode == "block" and worst >= 2) else "redact" if mode in ("redact", "block") and any(i["rule"] in ("credential", "pii_not_in_context", "active_markup", "external_image") for i in issues) else "warn"
        if issues:
            self.app.audit.record("sec.output.flagged", tenant_id=tenant_id, outcome=action, detail={"rules": sorted({i["rule"] for i in issues})})
        return {"action": action, "text": None if action == "block" else out, "issues": issues, "clean": not issues}


# --------------------------------------------------------------------------- SEC013
ARG_DENY_DEFAULT = [(re.compile(r"(?i)(?:;|--|/\*)\s*(?:drop|delete|truncate|alter|grant)\b"), "SQL statement chaining"), (re.compile(r"\.\./|\.\.\\"), "path traversal"),
                    (re.compile(r"(?i)\b(?:rm\s+-rf|chmod\s+777|curl\s+[^|]+\|\s*(?:sh|bash))\b"), "shell command"), (re.compile(r"(?i)<\s*script\b"), "script markup")]


class ToolGuard:
    def __init__(self, app, detector: InjectionDetector, scanner: SensitiveScanner):
        self.app, self.db, self.detector, self.scanner = app, app.db, detector, scanner

    # policy store ---------------------------------------------------------
    def set_policy(self, p: Principal, tool: str, *, allowed_roles: list[str] | None = None, require_approval: bool = False, arg_rules: dict | None = None, max_per_hour: int | None = None,
                   block_when_tainted: bool = False, enabled: bool = True) -> dict:
        if not re.fullmatch(r"[A-Za-z0-9_.*:-]{1,80}", tool or ""):
            raise ValidationError("tool name may contain letters, digits and . _ : - * only")
        roles = allowed_roles if allowed_roles is not None else list(ROLES)
        bad = [r for r in roles if r not in ROLES]
        if bad:
            raise ValidationError(f"unknown roles {bad}")
        for arg, rule in (arg_rules or {}).items():
            if not isinstance(rule, dict) or set(rule) - {"type", "max_len", "pattern", "forbid_pattern", "choices", "min", "max", "domains", "no_pii", "required"}:
                raise ValidationError(f"argument rule for '{arg}' has unknown keys")
            for k in ("pattern", "forbid_pattern"):
                if k in rule:
                    try:
                        re.compile(rule[k])
                    except re.error as exc:
                        raise ValidationError(f"argument '{arg}' {k} is not a valid expression: {exc}") from exc
        row = self.db.one("SELECT id FROM sec_tool_policies WHERE tenant_id=? AND tool=?", [p.tenant_id, tool])
        data = {"allowed_roles": jdumps(roles), "require_approval": int(require_approval), "arg_rules": jdumps(arg_rules or {}), "max_per_hour": max_per_hour, "block_when_tainted": int(block_when_tainted),
                "enabled": int(enabled), "updated_by": p.user_id, "updated_at": now()}
        if row:
            self.db.update("sec_tool_policies", data, "id=?", [row["id"]])
        else:
            self.db.insert("sec_tool_policies", {"id": new_id("tpl"), "tenant_id": p.tenant_id, "tool": tool, **data})
        self.app.audit.record("sec.tool_policy.set", actor=p.user_id, tenant_id=p.tenant_id, target=tool, detail={"approval": require_approval, "roles": roles, "enabled": enabled})
        return self.get_policy(p.tenant_id, tool)

    def get_policy(self, tenant_id: str, tool: str) -> dict:
        row = self.db.one("SELECT * FROM sec_tool_policies WHERE tenant_id=? AND tool=?", [tenant_id, tool])
        if not row:
            raise NotFound(f"no policy for tool '{tool}'")
        return self._pub(row)

    @staticmethod
    def _pub(row: dict) -> dict:
        return {**row, "allowed_roles": jloads(row["allowed_roles"], []), "arg_rules": jloads(row["arg_rules"], {}), "require_approval": bool(row["require_approval"]), "enabled": bool(row["enabled"]),
                "block_when_tainted": bool(row["block_when_tainted"])}

    def policies(self, tenant_id: str) -> list[dict]:
        return [self._pub(r) for r in self.db.query("SELECT * FROM sec_tool_policies WHERE tenant_id=? ORDER BY tool", [tenant_id])]

    def delete_policy(self, p: Principal, tool: str) -> dict:
        if not self.db.execute("DELETE FROM sec_tool_policies WHERE tenant_id=? AND tool=?", [p.tenant_id, tool]):
            raise NotFound("policy not found")
        self.app.audit.record("sec.tool_policy.delete", actor=p.user_id, tenant_id=p.tenant_id, target=tool)
        return {"deleted": tool}

    def _find(self, tenant_id: str, tool: str) -> dict | None:
        exact = self.db.one("SELECT * FROM sec_tool_policies WHERE tenant_id=? AND tool=?", [tenant_id, tool])
        if exact:
            return self._pub(exact)
        for r in self.db.query("SELECT * FROM sec_tool_policies WHERE tenant_id=? AND tool LIKE '%*%' ORDER BY length(tool) DESC", [tenant_id]):
            if fnmatch.fnmatch(tool, r["tool"]):
                return self._pub(r)
        return None

    # evaluation -----------------------------------------------------------
    def evaluate(self, p: Principal, tool: str, args: dict, *, side_effect: str = "read", permission: str | None = None, tainted: bool = False, approved: bool = False, record: bool = True) -> dict:
        reasons: list[str] = []
        decision = "allow"
        pol = self._find(p.tenant_id, tool)

        def deny(msg):
            nonlocal decision
            decision = "deny"
            reasons.append(msg)
        if pol is None:
            if self.app.config.get("sec.tools_default_deny", p.tenant_id, False):
                deny("no policy exists for this tool and the institution denies unlisted tools")
            elif side_effect in ("write", "external") and self.app.config.get("sec.tools_write_needs_approval", p.tenant_id, False):
                decision = "needs_approval"
                reasons.append(f"'{side_effect}' tools need a human to approve each call unless a policy says otherwise")
        else:
            if not pol["enabled"]:
                deny("the tool is switched off by policy")
            if p.role not in pol["allowed_roles"]:
                deny(f"role '{p.role}' is not allowed to use this tool")
            if permission and permission in PERMISSIONS and not p.can(permission):
                deny(f"the person lacks permission '{permission}'")
            for arg, rule in pol["arg_rules"].items():
                problem = self._check_arg(arg, args.get(arg), rule)
                if problem:
                    deny(problem)
            if pol["require_approval"] and decision == "allow":
                decision = "needs_approval"
                reasons.append("policy requires human approval")
            if pol["max_per_hour"] and decision != "deny":
                used = self.db.scalar("SELECT COUNT(*) FROM sec_tool_decisions WHERE tenant_id=? AND user_id=? AND tool=? AND decision IN ('allow','needs_approval') AND created_at>=?", [p.tenant_id, p.user_id, tool, now() - 3600], default=0)
                if used >= pol["max_per_hour"]:
                    deny(f"hourly limit of {pol['max_per_hour']} calls reached")
            if tainted and pol["block_when_tainted"] and decision != "deny":
                if approved:
                    reasons.append("untrusted content influenced this call; a human approved it")
                else:
                    decision = "needs_approval"
                    reasons.append("untrusted content has influenced this conversation, so a human must approve this call")
        for name, val in (args or {}).items():
            if isinstance(val, str):
                for rx, label in ARG_DENY_DEFAULT:
                    if rx.search(val):
                        deny(f"argument '{name}' contains {label}")
                if tainted and len(val) > 20:
                    scan = self.detector.scan(val, source="tool")
                    if scan["verdict"] == "injection":
                        deny(f"argument '{name}' repeats an injection attempt")
        if decision == "needs_approval" and approved:
            decision = "allow"
            reasons.append("approved by a human")
        if record:
            self.db.insert("sec_tool_decisions", {"tenant_id": p.tenant_id, "user_id": p.user_id, "tool": tool, "decision": decision, "reasons": jdumps(reasons), "args_sha": sha256(json.dumps(args, sort_keys=True, default=str)), "created_at": now()})
            if decision == "deny":
                self.app.audit.record("sec.tool.denied", actor=p.user_id, tenant_id=p.tenant_id, target=tool, outcome="denied", detail={"reasons": reasons[:3]})
        return {"decision": decision, "reasons": reasons, "tool": tool, "policy": bool(pol)}

    def _check_arg(self, name: str, value, rule: dict) -> str | None:
        if value is None:
            return f"argument '{name}' is required" if rule.get("required") else None
        t = rule.get("type")
        if t and not isinstance(value, {"string": str, "integer": int, "number": (int, float), "boolean": bool, "array": list, "object": dict}[t]):
            return f"argument '{name}' must be {t}"
        if isinstance(value, str):
            if "max_len" in rule and len(value) > rule["max_len"]:
                return f"argument '{name}' is longer than {rule['max_len']} characters"
            if "pattern" in rule and not re.fullmatch(rule["pattern"], value):
                return f"argument '{name}' has an unexpected format"
            if "forbid_pattern" in rule and re.search(rule["forbid_pattern"], value):
                return f"argument '{name}' contains forbidden content"
            if rule.get("no_pii") and self.scanner.scan(value, special=False):
                return f"argument '{name}' contains personal data"
            if "domains" in rule:
                for u in URL_RX.findall(value):
                    host = (urlparse(u).hostname or "").lower()
                    if not any(host == d or host.endswith("." + d) for d in rule["domains"]):
                        return f"argument '{name}' points at '{host}', which is not allowed"
        if "choices" in rule and value not in rule["choices"]:
            return f"argument '{name}' must be one of {rule['choices']}"
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            if "min" in rule and value < rule["min"]:
                return f"argument '{name}' is below {rule['min']}"
            if "max" in rule and value > rule["max"]:
                return f"argument '{name}' is above {rule['max']}"
        return None

    def enforce(self, p: Principal, tool: str, args: dict, **kw) -> dict:
        res = self.evaluate(p, tool, args, **kw)
        if res["decision"] == "deny":
            raise Forbidden("this tool call is not permitted: " + "; ".join(res["reasons"][:2]), detail={"tool": tool, "reasons": res["reasons"]})
        return res

    def decisions(self, tenant_id: str, *, tool: str | None = None, decision: str | None = None, days: int = 7, limit: int = 100) -> dict:
        where, params = "tenant_id=? AND created_at>=?", [tenant_id, now() - days * 86400]
        for col, v in (("tool", tool), ("decision", decision)):
            if v:
                where += f" AND {col}=?"
                params.append(v)
        rows = self.db.query(f"SELECT id,user_id,tool,decision,reasons,created_at FROM sec_tool_decisions WHERE {where} ORDER BY id DESC LIMIT ?", params + [min(limit, 500)])
        for r in rows:
            r["reasons"] = jloads(r["reasons"], [])
        summary = self.db.query(f"SELECT decision, COUNT(*) n FROM sec_tool_decisions WHERE {where} GROUP BY decision", params)
        return {"summary": {r["decision"]: r["n"] for r in summary}, "decisions": rows}
