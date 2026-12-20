"""SEC018 Data Retention Policies, SEC019 Data Deletion Workflows, SEC020 Consent Management.

Retention: a policy says "rows of table X older than N days are deleted (or have these columns blanked)".  Policies are validated against the live schema, can never target the audit log, users or the
security tables, always carry the tenant condition, and honour legal holds.  ``plan`` shows the effect first; ``run`` applies it.

Deletion workflow: a person (or the registrar on their behalf) asks for erasure; the request is planned through the privacy hub, checked against legal holds and running work, approved by a security
officer who is not the requester, executed, and closed with a certificate (counts and a hash, never the data).  Requests have a due date and an overdue scan.

Consent: purposes with versions, grants and withdrawals kept as an append-only ledger.  A new purpose version requires fresh consent.  ``require`` is what other modules call before they act.
"""
from __future__ import annotations

import re

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id, sha256_hex
from ..errors import Conflict, Forbidden, NotFound, ValidationError
from .common import require_choice

PROTECTED = {"audit_log", "users", "tenants", "config_versions", "schema_migrations", "sec_keyring", "sec_secrets", "sec_credentials", "sec_holds", "sec_deletions", "sec_consents", "sec_incidents", "sec_incident_events"}
SAFE_FILTER = re.compile(r"^[A-Za-z0-9_ =<>!'.,()%:-]{1,300}$")
BAD_WORDS = re.compile(r"(?i)\b(select|union|insert|update|delete|drop|alter|attach|pragma|exec)\b|--|/\*")
OWNER_COLS = ("user_id", "owner_id", "requester_id", "subject_user_id")
DEFAULT_POLICIES = [("ins-questions", "ins_questions", "created_at", 180, "delete"), ("prompt-log", "sec_prompt_log", "created_at", 90, "delete"), ("login-attempts", "sec_login_attempts", "created_at", 90, "delete"),
                    ("tool-decisions", "sec_tool_decisions", "created_at", 180, "delete"), ("health-checks", "health_checks", "checked_at", 14, "delete"), ("usage-meter", "usage_meter", "created_at", 400, "delete"),
                    ("integration-audit", "intg_audit", "created_at", 730, "delete"), ("notifications", "intg_notifications", "created_at", 180, "delete"), ("records-cache", "intg_records_cache", "expires_at", 0, "delete")]


class RetentionService:
    def __init__(self, app):
        self.app, self.db = app, app.db

    def _cols(self, table: str) -> list[str]:
        return [r["name"] for r in self.db.query(f"PRAGMA table_info({table})")] if self.db.dialect == "sqlite" else []

    def create(self, p: Principal, name: str, table_name: str, time_col: str, days: int, *, action: str = "delete", filter_sql: str = "", anonymise: dict | None = None, enabled: bool = True) -> dict:
        require_choice(action, ("delete", "anonymise"), "action")
        if not re.fullmatch(r"[a-z0-9-]{2,60}", name or ""):
            raise ValidationError("policy name: lowercase letters, digits and - (2-60 characters)")
        if table_name in PROTECTED or table_name.startswith("schema_"):
            raise ValidationError(f"'{table_name}' is protected and cannot have a retention policy")
        if table_name not in self.db.tables():
            raise ValidationError(f"table '{table_name}' does not exist")
        cols = self._cols(table_name)
        if time_col not in cols:
            raise ValidationError(f"'{time_col}' is not a column of {table_name}")
        if days < 0 or days > 3650:
            raise ValidationError("days must be between 0 and 3650")
        if filter_sql and (not SAFE_FILTER.match(filter_sql) or BAD_WORDS.search(filter_sql)):
            raise ValidationError("filter may only contain simple comparisons (letters, digits, = < > ! quotes, brackets)")
        if action == "anonymise":
            bad = [c for c in (anonymise or {}) if c not in cols or c in ("id", "tenant_id", time_col)]
            if not anonymise or bad:
                raise ValidationError(f"anonymise needs columns of {table_name} (not id, tenant_id or the time column); invalid: {bad}")
        if self.db.one("SELECT 1 FROM sec_retention_policies WHERE tenant_id=? AND name=?", [p.tenant_id, name]):
            raise Conflict(f"policy '{name}' exists")
        pid = new_id("ret")
        self.db.insert("sec_retention_policies", {"id": pid, "tenant_id": p.tenant_id, "name": name, "table_name": table_name, "time_col": time_col, "filter_sql": filter_sql or None, "days": days, "action": action,
                                                  "anonymise": jdumps(anonymise or {}), "enabled": int(enabled), "created_by": p.user_id, "created_at": now()})
        self.app.audit.record("sec.retention.create", actor=p.user_id, tenant_id=p.tenant_id, target=name, detail={"table": table_name, "days": days, "action": action})
        return self.get(p.tenant_id, name)

    def get(self, tenant_id: str, name: str) -> dict:
        r = self.db.one("SELECT * FROM sec_retention_policies WHERE tenant_id=? AND name=?", [tenant_id, name])
        if not r:
            raise NotFound("policy not found")
        return {**r, "anonymise": jloads(r["anonymise"], {}), "enabled": bool(r["enabled"])}

    def policies(self, tenant_id: str) -> list[dict]:
        return [self.get(tenant_id, r["name"]) for r in self.db.query("SELECT name FROM sec_retention_policies WHERE tenant_id=? ORDER BY name", [tenant_id])]

    def set_enabled(self, p: Principal, name: str, enabled: bool) -> dict:
        self.get(p.tenant_id, name)
        self.db.execute("UPDATE sec_retention_policies SET enabled=? WHERE tenant_id=? AND name=?", [int(enabled), p.tenant_id, name])
        self.app.audit.record("sec.retention.toggle", actor=p.user_id, tenant_id=p.tenant_id, target=name, detail={"enabled": enabled})
        return self.get(p.tenant_id, name)

    def delete(self, p: Principal, name: str) -> dict:
        if not self.db.execute("DELETE FROM sec_retention_policies WHERE tenant_id=? AND name=?", [p.tenant_id, name]):
            raise NotFound("policy not found")
        self.app.audit.record("sec.retention.delete", actor=p.user_id, tenant_id=p.tenant_id, target=name)
        return {"deleted": name}

    def seed_defaults(self, p: Principal) -> dict:
        made = []
        for name, table, col, days, action in DEFAULT_POLICIES:
            if table in self.db.tables() and not self.db.one("SELECT 1 FROM sec_retention_policies WHERE tenant_id=? AND name=?", [p.tenant_id, name]):
                self.create(p, name, table, col, days, action=action, enabled=False)
                made.append(name)
        return {"created_disabled": made, "note": "Review each policy and enable it; nothing is deleted until a policy is enabled."}

    # ---------------------------------------------------------------- holds
    def create_hold(self, p: Principal, name: str, reason: str, *, user_ids: list[str] | None = None, tables: list[str] | None = None) -> dict:
        if len((reason or "").strip()) < 10:
            raise ValidationError("a hold needs a reason (10+ characters), for example the case reference")
        if not user_ids and not tables:
            raise ValidationError("a hold must name user_ids and/or tables")
        hid = new_id("hld")
        self.db.insert("sec_holds", {"id": hid, "tenant_id": p.tenant_id, "name": name[:80], "scope": jdumps({"user_ids": user_ids or [], "tables": tables or []}), "reason": reason[:300], "created_by": p.user_id, "created_at": now()})
        self.app.audit.record("sec.hold.create", actor=p.user_id, tenant_id=p.tenant_id, target=hid, detail={"name": name, "users": len(user_ids or []), "tables": tables or []})
        return {"id": hid, "name": name, "scope": {"user_ids": user_ids or [], "tables": tables or []}, "status": "active"}

    def release_hold(self, p: Principal, hid: str) -> dict:
        if not self.db.execute("UPDATE sec_holds SET status='released', released_at=? WHERE id=? AND tenant_id=? AND status='active'", [now(), hid, p.tenant_id]):
            raise NotFound("active hold not found")
        self.app.audit.record("sec.hold.release", actor=p.user_id, tenant_id=p.tenant_id, target=hid)
        return {"released": hid}

    def holds(self, tenant_id: str, active_only: bool = True) -> list[dict]:
        rows = self.db.query("SELECT * FROM sec_holds WHERE tenant_id=?" + (" AND status='active'" if active_only else "") + " ORDER BY created_at DESC", [tenant_id])
        for r in rows:
            r["scope"] = jloads(r["scope"], {})
        return rows

    def held_users(self, tenant_id: str) -> set:
        return {u for h in self.holds(tenant_id) for u in h["scope"].get("user_ids", [])}

    def held_tables(self, tenant_id: str) -> set:
        return {t for h in self.holds(tenant_id) for t in h["scope"].get("tables", [])}

    # ---------------------------------------------------------------- plan and run
    def _where(self, pol: dict) -> tuple[str, list, list]:
        cols = self._cols(pol["table_name"])
        where, params, notes = f"{pol['time_col']}<?", [now() - pol["days"] * 86400], []
        if "tenant_id" in cols:
            where, params = where + " AND tenant_id=?", params + [pol["tenant_id"]]
        if pol["filter_sql"]:
            where += f" AND ({pol['filter_sql']})"
        held = list(self.held_users(pol["tenant_id"]))
        owner = next((c for c in OWNER_COLS if c in cols), None)
        if held and owner:
            where += f" AND ({owner} IS NULL OR {owner} NOT IN ({','.join('?' * len(held))}))"
            params += held
            notes.append(f"{len(held)} person(s) under legal hold are skipped")
        return where, params, notes

    def plan(self, tenant_id: str) -> dict:
        out = []
        held_t = self.held_tables(tenant_id)
        for pol in self.policies(tenant_id):
            if pol["table_name"] in held_t:
                out.append({"policy": pol["name"], "table": pol["table_name"], "would_affect": 0, "skipped": "table is under legal hold", "enabled": pol["enabled"]})
                continue
            where, params, notes = self._where(pol)
            n = self.db.scalar(f"SELECT COUNT(*) FROM {pol['table_name']} WHERE {where}", params, default=0)
            out.append({"policy": pol["name"], "table": pol["table_name"], "action": pol["action"], "older_than_days": pol["days"], "would_affect": n, "notes": notes, "enabled": pol["enabled"]})
        return {"policies": out, "total_rows": sum(o["would_affect"] for o in out if o["enabled"])}

    def run(self, tenant_id: str, *, actor: str | None = None, only: str | None = None) -> dict:
        results = []
        held_t = self.held_tables(tenant_id)
        for pol in self.policies(tenant_id):
            if not pol["enabled"] or (only and pol["name"] != only):
                continue
            if pol["table_name"] in held_t:
                results.append({"policy": pol["name"], "affected": 0, "skipped": "legal hold"})
                continue
            where, params, _ = self._where(pol)
            if pol["action"] == "delete":
                n = self.db.execute(f"DELETE FROM {pol['table_name']} WHERE {where}", params)
            else:
                sets = ", ".join(f"{c}=?" for c in pol["anonymise"])
                n = self.db.execute(f"UPDATE {pol['table_name']} SET {sets} WHERE {where}", list(pol["anonymise"].values()) + params)
            self.db.update("sec_retention_policies", {"last_run_at": now(), "last_affected": n}, "id=?", [pol["id"]])
            results.append({"policy": pol["name"], "affected": n, "action": pol["action"]})
        self.app.audit.record("sec.retention.run", actor=actor, tenant_id=tenant_id, detail={"affected": {r["policy"]: r["affected"] for r in results}})
        return {"ran_at": now(), "results": results, "total_rows": sum(r["affected"] for r in results)}


class DeletionWorkflow:
    def __init__(self, app, retention: RetentionService):
        self.app, self.db, self.retention = app, app.db, retention

    def request(self, p: Principal, subject_user_id: str | None = None, *, reason: str = "", areas: list[str] | None = None) -> dict:
        subject = subject_user_id or p.user_id
        if subject != p.user_id and not p.can("sec.officer"):
            raise Forbidden("you can only request erasure of your own data")
        if not self.db.one("SELECT 1 FROM users WHERE id=? AND tenant_id=?", [subject, p.tenant_id]):
            raise NotFound("user not found")
        if self.db.one("SELECT id FROM sec_deletions WHERE tenant_id=? AND subject_user_id=? AND status IN ('requested','approved')", [p.tenant_id, subject]):
            raise Conflict("an erasure request for this person is already open")
        sp = self.app.users.principal(subject)
        plan = self.app.privacy.plan(sp, areas)
        holds = subject in self.retention.held_users(p.tenant_id)
        rid = new_id("del")
        days = int(self.app.config.get("sec.deletion_due_days", p.tenant_id, 30))
        self.db.insert("sec_deletions", {"id": rid, "tenant_id": p.tenant_id, "subject_user_id": subject, "requested_by": p.user_id, "reason": reason[:300], "scope": jdumps(areas or []), "status": "blocked" if holds else "requested",
                                         "plan": jdumps({**plan, "legal_hold": holds}), "due_at": now() + days * 86400, "created_at": now(), "updated_at": now()})
        self.app.audit.record("sec.deletion.request", actor=p.user_id, tenant_id=p.tenant_id, target=subject, detail={"id": rid, "legal_hold": holds})
        return self.get(p, rid)

    def get(self, p: Principal, rid: str) -> dict:
        r = self.db.one("SELECT * FROM sec_deletions WHERE id=? AND tenant_id=?", [rid, p.tenant_id])
        if not r or (r["subject_user_id"] != p.user_id and r["requested_by"] != p.user_id and not p.can("sec.officer")):
            raise NotFound("request not found")
        return {**r, "scope": jloads(r["scope"], []), "plan": jloads(r["plan"], {}), "result": jloads(r["result"], {}), "certificate": jloads(r["certificate"], None), "overdue": r["status"] in ("requested", "approved") and r["due_at"] < now()}

    def list(self, p: Principal, status: str | None = None) -> list[dict]:
        sql, params = "SELECT id FROM sec_deletions WHERE tenant_id=?", [p.tenant_id]
        if not p.can("sec.officer"):
            sql, params = sql + " AND (subject_user_id=? OR requested_by=?)", params + [p.user_id, p.user_id]
        if status:
            sql, params = sql + " AND status=?", params + [status]
        return [self.get(p, r["id"]) for r in self.db.query(sql + " ORDER BY created_at DESC LIMIT 100", params)]

    def decide(self, p: Principal, rid: str, approve: bool, note: str = "") -> dict:
        r = self.get(p, rid)
        if r["status"] != "requested":
            raise Conflict(f"request is {r['status']}")
        if r["requested_by"] == p.user_id and not self.app.config.get("sec.allow_self_approval", p.tenant_id, False):
            raise Forbidden("a request must be decided by someone other than the person who made it")
        if r["subject_user_id"] in self.retention.held_users(p.tenant_id) and approve:
            raise Conflict("the person's data is under legal hold")
        self.db.update("sec_deletions", {"status": "approved" if approve else "rejected", "approved_by": p.user_id, "updated_at": now(), "result": jdumps({"note": note[:300]})}, "id=?", [rid])
        self.app.audit.record("sec.deletion.decide", actor=p.user_id, tenant_id=p.tenant_id, target=r["subject_user_id"], detail={"approved": approve})
        return self.get(p, rid)

    def execute(self, p: Principal, rid: str) -> dict:
        r = self.get(p, rid)
        if r["status"] != "approved":
            raise Conflict("only an approved request can be executed")
        self.app.sec.oversight.gate(p, "sec", "deletion.execute", "erasure", rid, {"scope": r["scope"]}, what="carrying out this erasure")
        sp = self.app.users.principal(r["subject_user_id"])
        try:
            res = self.app.privacy.erase(sp, "ERASE MY DATA", r["scope"] or None)
        except Conflict as exc:
            self.db.update("sec_deletions", {"status": "blocked", "result": jdumps({"blockers": exc.detail.get("blockers", [])}), "updated_at": now()}, "id=?", [rid])
            raise
        counts = {a: {k: sum(v for kk, v in d.items() if kk in ("deleted", "anonymised")) for k, d in rr.items()} for a, rr in res["result"].items()}
        cert = {"certificate_id": "CERT-" + new_id()[:10].upper(), "subject_hash": sha256_hex(r["subject_user_id"])[:16], "executed_at": now(), "counts": counts, "kept": {a: {k: d.get("reason") for k, d in rr.items() if "kept" in d} for a, rr in res["result"].items()},
                "approved_by": r["approved_by"], "statement": "Personal data in the listed areas was erased or anonymised. Records kept are listed with the reason. Audit entries are retained for accountability."}
        cert["integrity"] = sha256_hex(jdumps(cert))
        self.db.update("sec_deletions", {"status": "executed", "executed_at": now(), "result": jdumps(counts), "certificate": jdumps(cert), "updated_at": now()}, "id=?", [rid])
        prompts = self.db.execute("DELETE FROM sec_prompt_log WHERE tenant_id=? AND user_id=?", [p.tenant_id, r["subject_user_id"]])
        self.app.audit.record("sec.deletion.execute", actor=p.user_id, tenant_id=p.tenant_id, target=cert["subject_hash"], detail={"certificate": cert["certificate_id"], "prompts_deleted": prompts})
        return self.get(p, rid)

    def overdue(self, tenant_id: str) -> list[dict]:
        return self.db.query("SELECT id, subject_user_id, status, due_at FROM sec_deletions WHERE tenant_id=? AND status IN ('requested','approved','blocked') AND due_at<?", [tenant_id, now()])


class ConsentManager:
    DEFAULTS = [("ai_assistant_use", "Use of the SILAS AI assistant", "Your questions and the answers are processed to help you and are kept for the retention period.", 1, "legitimate_interest"),
                ("portal_record_access", "Reading your own portal record", "SILAS reads your own fee balance, registration and library status from the college portal to answer your questions.", 0, "consent"),
                ("external_model_use", "Sending text to an external AI provider", "When no local model is available, text with personal identifiers removed may be sent to an external provider.", 0, "consent"),
                ("usage_analytics", "Anonymous usage analytics", "Counts of questions by topic, with small groups hidden, help the college improve its services.", 0, "consent")]

    def __init__(self, app):
        self.app, self.db = app, app.db

    def seed(self, tenant_id: str) -> int:
        n = 0
        for key, title, desc, req, basis in self.DEFAULTS:
            if not self.db.one("SELECT 1 FROM sec_consent_purposes WHERE tenant_id=? AND key=?", [tenant_id, key]):
                self.db.insert("sec_consent_purposes", {"id": new_id("cpu"), "tenant_id": tenant_id, "key": key, "title": title, "description": desc, "required": req, "lawful_basis": basis, "created_at": now()})
                n += 1
        return n

    def define(self, p: Principal, key: str, title: str, description: str, *, required: bool = False, lawful_basis: str = "consent") -> dict:
        require_choice(lawful_basis, ("consent", "contract", "legal_obligation", "vital_interest", "public_task", "legitimate_interest"), "lawful_basis")
        if not re.fullmatch(r"[a-z0-9_]{3,50}", key or ""):
            raise ValidationError("key: lowercase letters, digits and _ (3-50)")
        row = self.db.one("SELECT * FROM sec_consent_purposes WHERE tenant_id=? AND key=?", [p.tenant_id, key])
        if row:
            changed = (row["title"], row["description"], row["lawful_basis"]) != (title, description, lawful_basis)
            self.db.update("sec_consent_purposes", {"title": title, "description": description, "required": int(required), "lawful_basis": lawful_basis, "version": row["version"] + (1 if changed else 0), "active": 1}, "id=?", [row["id"]])
        else:
            self.db.insert("sec_consent_purposes", {"id": new_id("cpu"), "tenant_id": p.tenant_id, "key": key, "title": title, "description": description, "required": int(required), "lawful_basis": lawful_basis, "created_at": now()})
        self.app.audit.record("sec.consent.purpose", actor=p.user_id, tenant_id=p.tenant_id, target=key)
        return self.purpose(p.tenant_id, key)

    def purpose(self, tenant_id: str, key: str) -> dict:
        r = self.db.one("SELECT * FROM sec_consent_purposes WHERE tenant_id=? AND key=?", [tenant_id, key])
        if not r:
            raise NotFound(f"consent purpose '{key}' not found")
        return {**r, "required": bool(r["required"]), "active": bool(r["active"])}

    def purposes(self, tenant_id: str) -> list[dict]:
        return [self.purpose(tenant_id, r["key"]) for r in self.db.query("SELECT key FROM sec_consent_purposes WHERE tenant_id=? AND active=1 ORDER BY key", [tenant_id])]

    def _latest(self, tenant_id: str, user_id: str, key: str) -> dict | None:
        return self.db.one("SELECT * FROM sec_consents WHERE tenant_id=? AND user_id=? AND purpose_key=? ORDER BY COALESCE(withdrawn_at, granted_at) DESC, rowid DESC LIMIT 1", [tenant_id, user_id, key])

    def grant(self, p: Principal, key: str, *, source: str = "api", evidence: dict | None = None) -> dict:
        pur = self.purpose(p.tenant_id, key)
        self.db.insert("sec_consents", {"id": new_id("con"), "tenant_id": p.tenant_id, "user_id": p.user_id, "purpose_key": key, "purpose_version": pur["version"], "status": "granted", "granted_at": now(), "source": source, "evidence": jdumps(evidence or {})})
        self.app.audit.record("sec.consent.grant", actor=p.user_id, tenant_id=p.tenant_id, target=key, detail={"version": pur["version"]})
        return self.status_for(p.tenant_id, p.user_id, key)

    def withdraw(self, p: Principal, key: str) -> dict:
        pur = self.purpose(p.tenant_id, key)
        if pur["required"] and pur["lawful_basis"] != "consent":
            raise Conflict("this purpose is not based on consent; contact the data protection officer to object")
        self.db.insert("sec_consents", {"id": new_id("con"), "tenant_id": p.tenant_id, "user_id": p.user_id, "purpose_key": key, "purpose_version": pur["version"], "status": "withdrawn", "withdrawn_at": now(), "source": "api"})
        self.app.audit.record("sec.consent.withdraw", actor=p.user_id, tenant_id=p.tenant_id, target=key)
        return self.status_for(p.tenant_id, p.user_id, key)

    def status_for(self, tenant_id: str, user_id: str, key: str) -> dict:
        pur = self.purpose(tenant_id, key)
        last = self._latest(tenant_id, user_id, key)
        granted = bool(last and last["status"] == "granted" and last["purpose_version"] == pur["version"])
        return {"purpose": key, "title": pur["title"], "granted": granted, "needs_reconsent": bool(last and last["status"] == "granted" and last["purpose_version"] != pur["version"]), "current_version": pur["version"],
                "since": last["granted_at"] if granted else None, "withdrawn_at": last["withdrawn_at"] if last and last["status"] == "withdrawn" else None, "required": pur["required"], "lawful_basis": pur["lawful_basis"]}

    def mine(self, p: Principal) -> list[dict]:
        return [self.status_for(p.tenant_id, p.user_id, x["key"]) for x in self.purposes(p.tenant_id)]

    def has(self, tenant_id: str, user_id: str, key: str) -> bool:
        pur = self.db.one("SELECT lawful_basis FROM sec_consent_purposes WHERE tenant_id=? AND key=? AND active=1", [tenant_id, key])
        if pur is None:
            return False
        if pur["lawful_basis"] != "consent":
            return True
        return self.status_for(tenant_id, user_id, key)["granted"]

    def require(self, p: Principal, key: str) -> None:
        if not self.has(p.tenant_id, p.user_id, key):
            raise Forbidden(f"your consent is needed for '{key}' before this can run", detail={"consent_required": key})

    def history(self, p: Principal, user_id: str | None = None) -> list[dict]:
        uid = user_id or p.user_id
        if uid != p.user_id:
            p.require("sec.officer")
        return self.db.query("SELECT purpose_key, purpose_version, status, granted_at, withdrawn_at, source FROM sec_consents WHERE tenant_id=? AND user_id=? ORDER BY rowid DESC LIMIT 200", [p.tenant_id, uid])

    def coverage(self, tenant_id: str) -> dict:
        users = self.db.scalar("SELECT COUNT(*) FROM users WHERE tenant_id=? AND status='active'", [tenant_id], default=0)
        out = []
        for pur in self.purposes(tenant_id):
            granted = sum(self.status_for(tenant_id, r["user_id"], pur["key"])["granted"] for r in self.db.query("SELECT DISTINCT user_id FROM sec_consents WHERE tenant_id=? AND purpose_key=?", [tenant_id, pur["key"]]))
            out.append({"purpose": pur["key"], "granted": granted, "of_active_users": users, "percent": round(100 * granted / users, 1) if users else 0.0, "basis": pur["lawful_basis"]})
        return {"purposes": out}
