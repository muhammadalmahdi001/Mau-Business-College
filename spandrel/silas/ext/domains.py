"""WEB021 Domain Allowlisting - tenant policy that decides which external hosts web research may contact.

Two modes (config ``web.domain_mode``): ``denylist`` (default - everything is allowed unless a deny rule matches) and ``allowlist`` (nothing is allowed unless an allow
rule matches).  Rules are matched by *specificity*: the longest matching pattern wins and a deny wins a tie, so ``allow *.ac.ke`` plus ``deny spam.ac.ke`` behaves as expected.

Pattern forms:  ``example.com`` (the host and every sub-domain), ``=www.example.com`` (that exact host only), ``*.ac.ke`` / ``.ac.ke`` (any host under that suffix).
"""
from __future__ import annotations

import re

from ..core.db import now
from ..core.security import Principal
from ..core.util import new_id
from ..errors import Conflict, NotFound, ValidationError
from .common import DomainBlocked, host_of, is_ip_literal

_LABEL = re.compile(r"^(?!-)[a-z0-9-]{1,63}(?<!-)$")


def normalise_pattern(raw: str) -> str:
    p = (raw or "").strip().lower()
    if not p:
        raise ValidationError("a domain pattern is required")
    if "://" in p:
        p = host_of(p)
    exact = p.startswith("=")
    p = p.lstrip("=")
    wildcard = p.startswith("*.") or p.startswith(".")
    p = p.lstrip("*").lstrip(".").rstrip(".")
    if not p or len(p) > 253:
        raise ValidationError("domain pattern is empty or too long")
    if "/" in p or " " in p or ":" in p and not is_ip_literal(p):
        raise ValidationError("a pattern is a host name, not a URL or path", detail={"pattern": raw})
    if not is_ip_literal(p):
        labels = p.split(".")
        if len(labels) < 2 and not wildcard:
            raise ValidationError("single-label patterns are only allowed as '*.tld' suffixes", detail={"pattern": raw})
        for lab in labels:
            if not _LABEL.match(lab):
                raise ValidationError(f"'{lab}' is not a valid domain label", detail={"pattern": raw})
    return ("=" if exact else "*." if wildcard else "") + p


def matches(pattern: str, host: str) -> int:
    """Returns the specificity (number of matched characters) when ``pattern`` covers ``host``, else 0."""
    host = host.lower().rstrip(".")
    if pattern.startswith("="):
        return len(pattern) if host == pattern[1:] else 0
    if pattern.startswith("*."):
        base = pattern[2:]
        return len(base) if host.endswith("." + base) else 0
    return len(pattern) if host == pattern or host.endswith("." + pattern) else 0


class DomainPolicy:
    def __init__(self, app):
        self.app, self.db = app, app.db

    def mode(self, tenant_id: str) -> str:
        m = str(self.app.config.get("web.domain_mode", tenant_id, "denylist")).lower()
        return m if m in ("allowlist", "denylist") else "denylist"

    def set_mode(self, p: Principal, mode: str) -> dict:
        p.require("web.admin")
        if mode not in ("allowlist", "denylist"):
            raise ValidationError("mode must be 'allowlist' or 'denylist'")
        self.app.config.set("web.domain_mode", mode, tenant_id=p.tenant_id, actor=p.user_id, reason="domain policy mode")
        self.app.audit.record("web.domain_mode", actor=p.user_id, tenant_id=p.tenant_id, detail={"mode": mode})
        return {"mode": mode, "rules": len(self.rules(p.tenant_id))}

    def rules(self, tenant_id: str) -> list[dict]:
        return self.db.query("SELECT id,pattern,action,reason,created_by,created_at FROM web_domain_rules WHERE tenant_id=? ORDER BY pattern", [tenant_id])

    def add(self, p: Principal, pattern: str, action: str, reason: str = "") -> dict:
        p.require("web.admin")
        if action not in ("allow", "deny"):
            raise ValidationError("action must be 'allow' or 'deny'")
        pat = normalise_pattern(pattern)
        if self.db.one("SELECT id FROM web_domain_rules WHERE tenant_id=? AND pattern=?", [p.tenant_id, pat]):
            raise Conflict(f"a rule for '{pat}' already exists; remove it first to change its action")
        rid = new_id("wdr")
        self.db.insert("web_domain_rules", {"id": rid, "tenant_id": p.tenant_id, "pattern": pat, "action": action, "reason": reason[:300], "created_by": p.user_id, "created_at": now()})
        self.app.audit.record("web.domain_rule_add", actor=p.user_id, tenant_id=p.tenant_id, target=rid, detail={"pattern": pat, "action": action})
        return {"id": rid, "pattern": pat, "action": action, "reason": reason}

    def import_rules(self, p: Principal, patterns: list[str], action: str, reason: str = "") -> dict:
        added, skipped = [], []
        for raw in patterns[:500]:
            try:
                added.append(self.add(p, raw, action, reason)["pattern"])
            except (Conflict, ValidationError) as exc:
                skipped.append({"pattern": raw, "reason": exc.message})
        return {"added": added, "skipped": skipped}

    def remove(self, p: Principal, rule_id: str) -> dict:
        p.require("web.admin")
        n = self.db.execute("DELETE FROM web_domain_rules WHERE id=? AND tenant_id=?", [rule_id, p.tenant_id])
        if not n:
            raise NotFound("rule not found")
        self.app.audit.record("web.domain_rule_remove", actor=p.user_id, tenant_id=p.tenant_id, target=rule_id)
        return {"removed": rule_id}

    def evaluate(self, tenant_id: str, url_or_host: str) -> dict:
        host = url_or_host if "/" not in url_or_host and ":" not in url_or_host.replace("[", "").replace("]", "") else host_of(url_or_host)
        host = host.lower().rstrip(".")
        mode = self.mode(tenant_id)
        best, best_score = None, 0
        for r in self.rules(tenant_id):
            s = matches(r["pattern"], host)
            if s and (s > best_score or (s == best_score and r["action"] == "deny")):
                best, best_score = r, s
        if best:
            allowed = best["action"] == "allow"
            return {"host": host, "allowed": allowed, "mode": mode, "rule": best["pattern"], "action": best["action"],
                    "reason": best["reason"] or f"matched {best['action']} rule '{best['pattern']}'"}
        if mode == "allowlist":
            return {"host": host, "allowed": False, "mode": mode, "rule": None, "action": None, "reason": "allowlist mode: no allow rule covers this host"}
        return {"host": host, "allowed": True, "mode": mode, "rule": None, "action": None, "reason": "denylist mode: no deny rule matches"}

    def check(self, tenant_id: str, url: str) -> dict:
        d = self.evaluate(tenant_id, host_of(url))
        if not d["allowed"]:
            raise DomainBlocked(f"'{d['host']}' is not permitted for web research: {d['reason']}", detail={"host": d["host"], "rule": d["rule"], "mode": d["mode"]})
        return d

    def filter_urls(self, tenant_id: str, urls: list[str]) -> tuple[list[str], list[dict]]:
        ok, blocked = [], []
        for u in urls:
            try:
                self.check(tenant_id, u)
                ok.append(u)
            except DomainBlocked as exc:
                blocked.append({"url": u, "reason": exc.message})
            except ValidationError as exc:
                blocked.append({"url": u, "reason": exc.message})
        return ok, blocked
