"""SEC021 AI Usage Policies, SEC022 Model Provider Data Handling Controls.

Usage policies are versioned documents (acceptable use of the assistant, rules for staff using AI on student data) that people must accept.  A policy marked ``enforce`` blocks the gated actions
until the current version is accepted; ``pending_for`` tells a client what the person still has to accept.

Provider controls record what each model provider does with data: where it is processed, whether it keeps prompts, whether it trains on them, whether a data-processing agreement is signed, which
sub-processors it uses and the highest classification it may receive.  ``gate`` answers "may this text go to that provider?" and ``audit`` lists every registered provider that falls short.
"""
from __future__ import annotations

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, ValidationError
from .common import LEVELS, at_most, max_level, rank, require_choice
from .detect import SensitiveScanner

LOCAL_KINDS = {"ollama", "huggingface_local", "huggingface", "custom_local", "local"}
KENYA_ADEQUATE = {"KE", "kenya"}


class UsagePolicies:
    def __init__(self, app):
        self.app, self.db = app, app.db

    def create(self, p: Principal, key: str, title: str, body: str, *, audience: list[str] | None = None, enforce: bool = False) -> dict:
        import re
        if not re.fullmatch(r"[a-z0-9-]{3,60}", key or ""):
            raise ValidationError("key: lowercase letters, digits and - (3-60)")
        if len(body or "") < 40:
            raise ValidationError("policy text is too short to be a policy")
        if self.db.one("SELECT 1 FROM sec_policies WHERE tenant_id=? AND key=?", [p.tenant_id, key]):
            raise Conflict(f"policy '{key}' exists; add a version instead")
        pid = new_id("pol")
        self.db.insert("sec_policies", {"id": pid, "tenant_id": p.tenant_id, "key": key, "title": title[:150], "audience": jdumps(audience or []), "enforce": int(enforce), "created_at": now()})
        self._version(p, pid, 1, body)
        self.app.audit.record("sec.policy.create", actor=p.user_id, tenant_id=p.tenant_id, target=key)
        return self.get(p.tenant_id, key)

    def _version(self, p: Principal, pid: str, n: int, body: str) -> None:
        self.db.insert("sec_policy_versions", {"id": new_id("pov"), "policy_id": pid, "tenant_id": p.tenant_id, "version": n, "body": body, "created_by": p.user_id, "created_at": now()})

    def add_version(self, p: Principal, key: str, body: str) -> dict:
        pol = self._row(p.tenant_id, key)
        n = self.db.scalar("SELECT MAX(version) FROM sec_policy_versions WHERE policy_id=?", [pol["id"]], default=0) + 1
        self._version(p, pol["id"], n, body)
        return {"key": key, "draft_version": n}

    def publish(self, p: Principal, key: str, version: int | None = None) -> dict:
        pol = self._row(p.tenant_id, key)
        v = version or self.db.scalar("SELECT MAX(version) FROM sec_policy_versions WHERE policy_id=?", [pol["id"]])
        row = self.db.one("SELECT * FROM sec_policy_versions WHERE policy_id=? AND version=?", [pol["id"], v])
        if not row:
            raise NotFound("version not found")
        if row["created_by"] == p.user_id and not self.app.config.get("sec.allow_self_approval", p.tenant_id, False):
            raise Forbidden("a policy must be published by someone other than its author")
        self.db.execute("UPDATE sec_policy_versions SET status='superseded' WHERE policy_id=? AND status='published'", [pol["id"]])
        self.db.update("sec_policy_versions", {"status": "published", "published_by": p.user_id, "published_at": now()}, "id=?", [row["id"]])
        self.db.update("sec_policies", {"current_version": v}, "id=?", [pol["id"]])
        self.app.audit.record("sec.policy.publish", actor=p.user_id, tenant_id=p.tenant_id, target=key, detail={"version": v})
        return self.get(p.tenant_id, key)

    def _row(self, tenant_id: str, key: str) -> dict:
        r = self.db.one("SELECT * FROM sec_policies WHERE tenant_id=? AND key=?", [tenant_id, key])
        if not r:
            raise NotFound(f"policy '{key}' not found")
        return r

    def get(self, tenant_id: str, key: str, *, with_body: bool = True) -> dict:
        r = self._row(tenant_id, key)
        cur = self.db.one("SELECT version, body, published_at, published_by FROM sec_policy_versions WHERE policy_id=? AND version=?", [r["id"], r["current_version"]]) if r["current_version"] else None
        out = {"key": key, "title": r["title"], "audience": jloads(r["audience"], []), "enforce": bool(r["enforce"]), "current_version": r["current_version"], "published_at": cur and cur["published_at"],
               "versions": self.db.query("SELECT version, status, created_by, published_at FROM sec_policy_versions WHERE policy_id=? ORDER BY version", [r["id"]])}
        if with_body and cur:
            out["body"] = cur["body"]
        return out

    def list(self, tenant_id: str) -> list[dict]:
        return [self.get(tenant_id, r["key"], with_body=False) for r in self.db.query("SELECT key FROM sec_policies WHERE tenant_id=? ORDER BY key", [tenant_id])]

    def accept(self, p: Principal, key: str, version: int | None = None) -> dict:
        r = self._row(p.tenant_id, key)
        if not r["current_version"]:
            raise Conflict("this policy has not been published")
        if version and version != r["current_version"]:
            raise Conflict(f"version {version} is not current (current is {r['current_version']})")
        self.db.insert("sec_policy_acceptances", {"policy_id": r["id"], "version": r["current_version"], "user_id": p.user_id, "tenant_id": p.tenant_id, "accepted_at": now()}, ignore=True)
        self.app.audit.record("sec.policy.accept", actor=p.user_id, tenant_id=p.tenant_id, target=key, detail={"version": r["current_version"]})
        return {"key": key, "accepted_version": r["current_version"]}

    def pending_for(self, p: Principal) -> list[dict]:
        out = []
        for r in self.db.query("SELECT * FROM sec_policies WHERE tenant_id=? AND current_version IS NOT NULL", [p.tenant_id]):
            aud = jloads(r["audience"], [])
            if aud and p.role not in aud:
                continue
            if not self.db.one("SELECT 1 FROM sec_policy_acceptances WHERE policy_id=? AND version=? AND user_id=?", [r["id"], r["current_version"], p.user_id]):
                out.append({"key": r["key"], "title": r["title"], "version": r["current_version"], "enforced": bool(r["enforce"])})
        return out

    def require_accepted(self, p: Principal) -> None:
        blocking = [x for x in self.pending_for(p) if x["enforced"]]
        if blocking:
            raise Forbidden("you must accept the AI usage policy before continuing", detail={"policies": blocking})

    def acceptance_report(self, tenant_id: str, key: str) -> dict:
        r = self._row(tenant_id, key)
        aud = jloads(r["audience"], [])
        users = self.db.query("SELECT id, role FROM users WHERE tenant_id=? AND status='active'", [tenant_id])
        users = [u for u in users if not aud or u["role"] in aud]
        accepted = {a["user_id"] for a in self.db.query("SELECT user_id FROM sec_policy_acceptances WHERE policy_id=? AND version=?", [r["id"], r["current_version"]])}
        by_role: dict[str, list] = {}
        for u in users:
            by_role.setdefault(u["role"], []).append(u["id"] in accepted)
        return {"policy": key, "version": r["current_version"], "audience_size": len(users), "accepted": sum(u["id"] in accepted for u in users),
                "percent": round(100 * sum(u["id"] in accepted for u in users) / len(users), 1) if users else 0.0, "by_role": {k: {"accepted": sum(v), "of": len(v)} for k, v in by_role.items()}}


class ProviderControls:
    def __init__(self, app, scanner: SensitiveScanner):
        self.app, self.db, self.scanner = app, app.db, scanner

    def set(self, p: Principal, name: str, *, region: str, retains_data: bool, retention_days: int | None = None, trains_on_data: bool = False, dpa_signed: bool = False,
            subprocessors: list[str] | None = None, max_classification: str = "public", approved: bool = False, notes: str = "") -> dict:
        require_choice(max_classification, LEVELS, "max_classification")
        if approved and trains_on_data and rank(max_classification) > 0:
            raise ValidationError("a provider that trains on submitted data may only be approved for public data")
        if approved and rank(max_classification) >= 2 and not dpa_signed and region.lower() not in {r.lower() for r in KENYA_ADEQUATE} | {"local"}:
            raise ValidationError("confidential data may only go to a provider with a signed data-processing agreement, or to one processed locally or in Kenya")
        prov = self.db.one("SELECT id FROM model_providers WHERE tenant_id=? AND name=?", [p.tenant_id, name])
        data = {"provider_id": prov["id"] if prov else None, "region": region[:60], "retains_data": int(retains_data), "retention_days": retention_days, "trains_on_data": int(trains_on_data), "dpa_signed": int(dpa_signed),
                "subprocessors": jdumps(subprocessors or []), "max_classification": max_classification, "approved": int(approved), "reviewed_at": now(), "notes": notes[:400], "updated_by": p.user_id, "updated_at": now()}
        if self.db.one("SELECT 1 FROM sec_provider_controls WHERE tenant_id=? AND name=?", [p.tenant_id, name]):
            self.db.update("sec_provider_controls", data, "tenant_id=? AND name=?", [p.tenant_id, name])
        else:
            self.db.insert("sec_provider_controls", {"id": new_id("pvc"), "tenant_id": p.tenant_id, "name": name, **data})
        self.app.audit.record("sec.provider.set", actor=p.user_id, tenant_id=p.tenant_id, target=name, detail={"approved": approved, "max": max_classification, "region": region})
        return self.get(p.tenant_id, name)

    def get(self, tenant_id: str, name: str) -> dict:
        r = self.db.one("SELECT * FROM sec_provider_controls WHERE tenant_id=? AND name=?", [tenant_id, name])
        if not r:
            raise NotFound(f"no data-handling record for provider '{name}'")
        return {**r, "subprocessors": jloads(r["subprocessors"], []), **{k: bool(r[k]) for k in ("retains_data", "trains_on_data", "dpa_signed", "approved")}}

    def list(self, tenant_id: str) -> list[dict]:
        return [self.get(tenant_id, r["name"]) for r in self.db.query("SELECT name FROM sec_provider_controls WHERE tenant_id=? ORDER BY name", [tenant_id])]

    def ceiling(self, tenant_id: str, provider_name: str) -> str:
        prov = self.db.one("SELECT kind FROM model_providers WHERE tenant_id=? AND name=?", [tenant_id, provider_name])
        if prov and prov["kind"] in LOCAL_KINDS:
            return "restricted"
        try:
            c = self.get(tenant_id, provider_name)
        except NotFound:
            return "public" if False else "none"
        return c["max_classification"] if c["approved"] else "none"

    def gate(self, tenant_id: str, provider_name: str, text: str) -> dict:
        ceil = self.ceiling(tenant_id, provider_name)
        s = self.scanner.summarise(text)
        if ceil == "none":
            return {"allowed": False, "reason": f"provider '{provider_name}' has no approved data-handling record", "level": s["level"], "ceiling": None}
        ok = at_most(s["level"], ceil) and not s["has_credentials"]
        return {"allowed": ok, "level": s["level"], "ceiling": ceil, "reason": "within the provider's approved classification" if ok else f"content is {s['level']}; provider is approved up to {ceil}" if not s["has_credentials"] else "credentials must never be sent"}

    def audit(self, tenant_id: str) -> dict:
        findings, rows = [], self.db.query("SELECT * FROM model_providers WHERE tenant_id=? AND enabled=1", [tenant_id])
        for pr in rows:
            if pr["kind"] in LOCAL_KINDS:
                continue
            try:
                c = self.get(tenant_id, pr["name"])
            except NotFound:
                findings.append({"provider": pr["name"], "severity": "high", "issue": "enabled but never reviewed: no data-handling record", "fix": "record region, retention, training use and DPA status"})
                continue
            if not c["approved"]:
                findings.append({"provider": pr["name"], "severity": "high", "issue": "enabled but not approved", "fix": "approve it or disable the provider"})
            if c["trains_on_data"]:
                findings.append({"provider": pr["name"], "severity": "high", "issue": "trains on submitted data", "fix": "opt out of training or restrict to public data"})
            if c["region"].lower() not in {r.lower() for r in KENYA_ADEQUATE} | {"local"} and rank(c["max_classification"]) >= 1:
                findings.append({"provider": pr["name"], "severity": "medium", "issue": f"processes in {c['region']}: cross-border transfer of personal data needs a documented safeguard", "fix": "record the transfer safeguard or lower max_classification to public"})
            if not c["dpa_signed"] and rank(c["max_classification"]) >= 1:
                findings.append({"provider": pr["name"], "severity": "medium", "issue": "no signed data-processing agreement", "fix": "sign a DPA or restrict to public data"})
            if c["reviewed_at"] and now() - c["reviewed_at"] > 365 * 86400:
                findings.append({"provider": pr["name"], "severity": "low", "issue": "review is more than a year old", "fix": "re-review"})
            if pr["data_policy"] == "local_only":
                findings.append({"provider": pr["name"], "severity": "info", "issue": "platform data_policy is local_only, so confidential data is blocked regardless of this record", "fix": ""})
        return {"providers_checked": len(rows), "findings": findings, "ok": not any(f["severity"] in ("high", "medium") for f in findings)}
