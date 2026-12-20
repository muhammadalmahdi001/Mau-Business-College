"""SEC004 Student Data Isolation, SEC005 Staff Data Isolation, SEC028 Tenant Isolation Testing.

Isolation is enforced in each module's own queries; this module is the *independent check* on that.

* ``IsolationPolicy`` is a registry that says, for each table holding personal or staff data, which column names the owner and which roles beyond the owner may see rows.  ``may_access`` decides for
  one row, ``scope`` gives the SQL fragment a new query should use, and ``coverage`` reports every table that has an owner column but no registered rule, and every tenant table without a tenant index.
* ``TenantIsolationTester`` runs *probes*: it builds a throw-away in-memory SILAS, creates two institutions with a student and a staff member each, has institution A create data through the real
  services, and checks that institution B (and another student in A) cannot read, list, search or change it.  A probe that finds a leak fails loudly with the evidence.  It never touches live data.
"""
from __future__ import annotations

import tempfile
import time
from dataclasses import dataclass

from ..core.db import now
from ..core.security import Principal
from ..errors import Forbidden, NotFound, SilasError, ValidationError

# table -> (owner column, extra roles that may see other people's rows, kind)
STUDENT_TABLES: dict[str, tuple[str, set, str]] = {
    "conversations": ("user_id", set(), "student"), "memory_items": ("user_id", set(), "student"), "ai_sessions": ("user_id", {"admin"}, "student"), "ins_questions": ("user_id", {"staff", "registrar", "admin"}, "student"),
    "ins_requests": ("requester_id", {"staff", "registrar", "admin"}, "student"), "ins_cases": ("subject_user_id", {"staff", "registrar", "admin"}, "student"), "edu_attempts": ("user_id", {"trainer", "staff", "registrar", "admin"}, "student"),
    "edu_mastery": ("user_id", {"trainer", "staff", "registrar", "admin"}, "student"), "edu_tutor_sessions": ("user_id", set(), "student"), "edu_plans": ("user_id", set(), "student"), "edu_feedback": ("user_id", {"trainer", "staff", "registrar", "admin"}, "student"),
    "ana_datasets": ("owner_id", set(), "student"), "doc_files": ("owner_id", set(), "student"), "agt_runs": ("user_id", {"admin"}, "student"), "res_projects": ("owner_id", set(), "student"),
    "intg_profiles": ("user_id", {"staff", "registrar", "admin"}, "student"), "intg_notifications": ("user_id", {"staff", "registrar", "admin"}, "student"), "intg_records_cache": ("user_id", set(), "student"),
    "sec_prompt_log": ("user_id", {"admin"}, "student"), "sec_consents": ("user_id", {"registrar", "admin"}, "student"), "ins_profiles": ("user_id", set(), "student"),
}
STAFF_TABLES: dict[str, tuple[str, set, str]] = {
    "ins_decisions": ("owner_id", {"staff", "registrar", "admin"}, "staff"), "ins_reports": ("user_id", {"registrar", "admin"}, "staff"), "ins_drafts": ("user_id", {"registrar", "admin"}, "staff"),
    "ins_record_versions": ("created_by", {"staff", "registrar", "admin"}, "staff"), "sec_incidents": ("owner_id", {"registrar", "admin"}, "staff"), "sec_alerts": ("handled_by", {"registrar", "admin"}, "staff"),
    "sec_governance": ("owner_id", {"registrar", "admin"}, "staff"), "sec_secrets": ("owner", {"admin"}, "staff"), "res_notes": ("author_id", set(), "staff"), "agt_agents": ("owner_id", {"admin"}, "staff"),
    "agt_workflows": ("owner_id", {"admin"}, "staff"), "sec_credentials": ("created_by", {"admin"}, "staff"),
}
REGISTRY = {**STUDENT_TABLES, **STAFF_TABLES}
OWNER_COLS = ("user_id", "owner_id", "requester_id", "subject_user_id", "created_by", "author_id")
GLOBAL_TABLES = {"tenants", "schema_migrations", "service_registry", "health_checks", "exceptions", "scheduled_tasks", "intg_nonces", "sec_keyring", "sec_revoked", "sec_credentials", "audit_log", "events", "jobs", "provider_keys"}


class IsolationPolicy:
    def __init__(self, app):
        self.app, self.db = app, app.db

    @staticmethod
    def rule(table: str) -> tuple[str, set, str] | None:
        return REGISTRY.get(table)

    def may_access(self, p: Principal, table: str, row: dict) -> bool:
        if row.get("tenant_id") not in (None, p.tenant_id):
            return False
        rule = REGISTRY.get(table)
        if rule is None:
            return True
        col, roles, _ = rule
        return row.get(col) == p.user_id or p.role in roles

    def require_access(self, p: Principal, table: str, row: dict | None) -> dict:
        if row is None or not self.may_access(p, table, row):
            raise NotFound("not found")       # never reveal that the row exists
        return row

    def scope(self, p: Principal, table: str, alias: str = "") -> tuple[str, list]:
        """SQL fragment (with a leading AND) that limits a query on ``table`` to what ``p`` may see."""
        a = alias + "." if alias else ""
        sql, params = f" AND {a}tenant_id=?", [p.tenant_id]
        rule = REGISTRY.get(table)
        if rule and p.role not in rule[1]:
            sql += f" AND {a}{rule[0]}=?"
            params.append(p.user_id)
        return sql, params

    def visible_tables(self, p: Principal) -> dict:
        return {"owner_only": sorted(t for t, (c, roles, k) in REGISTRY.items() if p.role not in roles), "broader_access": sorted(t for t, (c, roles, k) in REGISTRY.items() if p.role in roles)}

    def coverage(self) -> dict:
        if self.db.dialect != "sqlite":
            return {"supported": False, "note": "coverage inspection reads SQLite metadata; run it against a SQLite copy"}
        unregistered, no_tenant_index, global_with_owner, uniq_without_tenant = [], [], [], []
        stale = sorted(t for t in REGISTRY if t not in self.db.tables())
        for t in sorted(self.db.tables()):
            if t.startswith(("schema_", "sqlite_")):
                continue
            cols = [r["name"] for r in self.db.query(f"PRAGMA table_info({t})")]
            has_t = "tenant_id" in cols
            owners = [c for c in cols if c in OWNER_COLS]
            idx = self.db.query(f"PRAGMA index_list({t})")
            idx_cols = {i["name"]: [c["name"] for c in self.db.query(f"PRAGMA index_info({i['name']})")] for i in idx}
            if owners and t not in REGISTRY and t not in GLOBAL_TABLES and not t.endswith(("_events", "_versions", "_steps")):
                unregistered.append({"table": t, "owner_columns": owners})
            if has_t and not any("tenant_id" in c for c in idx_cols.values()) and t not in GLOBAL_TABLES:
                no_tenant_index.append(t)
            if not has_t and owners and t not in GLOBAL_TABLES:
                global_with_owner.append(t)
            for i in idx:
                if i["unique"] and has_t and i["origin"] == "c" and "tenant_id" not in idx_cols[i["name"]] and not t.startswith("sec_"):
                    uniq_without_tenant.append({"table": t, "index": i["name"], "columns": idx_cols[i["name"]]})
        problems = len(unregistered) + len(global_with_owner) + len(uniq_without_tenant)
        return {"supported": True, "registered_tables": len(REGISTRY), "stale_registrations": stale, "unregistered_owner_tables": unregistered, "tenant_tables_without_tenant_index": no_tenant_index,
                "tables_with_owner_but_no_tenant": global_with_owner, "unique_indexes_missing_tenant": uniq_without_tenant, "problems": problems, "ok": problems == 0}

    def staff_exposure(self, tenant_id: str) -> dict:
        """SEC005: for each staff-only table, which roles can read other people's rows - and whether that matches what the institution intends."""
        out = []
        for t, (col, roles, _) in STAFF_TABLES.items():
            if t in self.db.tables():
                out.append({"table": t, "owner_column": col, "roles_beyond_owner": sorted(roles), "students_can_read": "student" in roles, "trainers_can_read": "trainer" in roles,
                            "rows": self.db.scalar(f"SELECT COUNT(*) FROM {t}" + (" WHERE tenant_id=?" if self._has_tenant(t) else ""), [tenant_id] if self._has_tenant(t) else [], default=0)})
        leaks = [x["table"] for x in out if x["students_can_read"]]
        return {"tables": out, "student_visible_staff_tables": leaks, "ok": not leaks}

    def _has_tenant(self, table: str) -> bool:
        return "tenant_id" in [r["name"] for r in self.db.query(f"PRAGMA table_info({table})")] if self.db.dialect == "sqlite" else True


@dataclass
class ProbeResult:
    name: str
    passed: bool
    detail: str
    code: str = "SEC028"

    def to_dict(self) -> dict:
        return {"probe": self.name, "passed": self.passed, "detail": self.detail}


class TenantIsolationTester:
    """Runs on a scratch instance, never on the live database."""

    def __init__(self, app):
        self.app = app

    def _scratch(self):
        from ..core.config import Settings
        from ..core.lifecycle import SilasApp
        tmp = tempfile.mkdtemp(prefix="silas-iso-")
        s = Settings(database_url="sqlite:///:memory:", document_dir=tmp + "/docs", backup_dir=tmp + "/bk", secret_key="i" * 40, worker_count=1)
        sc = SilasApp.create(s)
        for t in ("iso-a", "iso-b"):
            sc.tenants.ensure(t, t.upper())
        mk = lambda t, role, ext: sc.users.principal(sc.users.upsert_external(t, ext, role=role, email=f"{ext}@x.test", display_name=ext)["id"])
        return sc, {"a_student": mk("iso-a", "student", "as1"), "a_student2": mk("iso-a", "student", "as2"), "a_staff": mk("iso-a", "staff", "af1"), "a_reg": mk("iso-a", "registrar", "ar1"),
                    "b_student": mk("iso-b", "student", "bs1"), "b_staff": mk("iso-b", "staff", "bf1"), "b_admin": mk("iso-b", "admin", "ba1"), "a_admin": mk("iso-a", "admin", "aadm")}

    @staticmethod
    def _blocked(fn) -> tuple[bool, str]:
        try:
            out = fn()
        except (NotFound, Forbidden, ValidationError) as exc:
            return True, f"refused: {exc.code}"
        except SilasError as exc:
            return True, f"refused: {exc.code}"
        empty = out in (None, [], {}) or (isinstance(out, dict) and not any(out.values()))
        return empty, "returned nothing" if empty else f"LEAK: returned {str(out)[:120]}"

    def run(self, *, probes: list[str] | None = None) -> dict:
        t0 = time.perf_counter()
        sc, u = self._scratch()
        results: list[ProbeResult] = []
        try:
            def probe(name, fn):
                if probes and name not in probes:
                    return
                try:
                    ok, detail = fn()
                except Exception as exc:  # noqa: BLE001 - a crashing probe is a failed probe, with the reason
                    ok, detail = False, f"probe error: {type(exc).__name__}: {exc}"
                results.append(ProbeResult(name, ok, detail))
            conv = sc.chat.store.create(u["a_student"], title="private")
            probe("chat.conversation.cross_tenant_get", lambda: self._blocked(lambda: sc.chat.store.get(u["b_student"], conv["id"])))
            probe("chat.conversation.same_tenant_other_student", lambda: self._blocked(lambda: sc.chat.store.get(u["a_student2"], conv["id"])))
            probe("chat.conversation.cross_tenant_list", lambda: self._blocked(lambda: sc.chat.store.list(u["b_admin"])))
            probe("chat.search.cross_tenant", lambda: self._blocked(lambda: sc.chat.store.search(u["b_admin"], "private")))
            req = sc.ins.desk.create(u["a_student"], "student_support", "My fees", "I cannot pay this term", confidential=True)
            probe("ins.request.cross_tenant_get", lambda: self._blocked(lambda: sc.ins.desk.get(u["b_admin"], req["id"])))
            probe("ins.request.other_student", lambda: self._blocked(lambda: sc.ins.desk.get(u["a_student2"], req["id"])))
            probe("ins.request.cross_tenant_queue", lambda: self._blocked(lambda: sc.ins.desk.queue(u["b_admin"])["requests"] if isinstance(sc.ins.desk.queue(u["b_admin"]), dict) and "requests" in sc.ins.desk.queue(u["b_admin"]) else sc.ins.desk.queue(u["b_admin"]).get("items", [])))
            sc.ins.store.put(u["a_staff"], "office", "iso-office", {"name": "Isolation Office", "location": "A block"}, title="Isolation Office", submit=True)
            sc.ins.store.approve(u["a_reg"], "office", "iso-office")
            probe("ins.records.cross_tenant_list", lambda: self._blocked(lambda: sc.ins.store.list(u["b_admin"], "office")["records"] if "records" in sc.ins.store.list(u["b_admin"], "office") else sc.ins.store.list(u["b_admin"], "office").get("items", [])))
            probe("ins.records.cross_tenant_get", lambda: self._blocked(lambda: sc.ins.store.get(u["b_admin"], "office", "iso-office")))
            src = sc.knowledge.repo.register_source(u["a_staff"], "A-only source")
            probe("knowledge.sources.cross_tenant", lambda: self._blocked(lambda: [s for s in sc.knowledge.repo.list_sources(u["b_admin"]) if s["id"] == src["id"]]))
            sc.sec.classification.set("iso-a", "table", "iso_probe", "restricted")
            probe("sec.classification.cross_tenant", lambda: self._blocked(lambda: [r for r in sc.db.query("SELECT * FROM sec_classification WHERE tenant_id=?", ["iso-b"])]))
            probe("sec.roles.cross_tenant", lambda: self._blocked(lambda: sc.sec.rbac.roles("iso-b")))
            sc.sec.rbac.create_role(sc.users.principal(sc.users.upsert_external("iso-a", "aa1", role="admin")["id"]), "iso-role", "staff", grants=["ins.approve"])
            probe("sec.roles.cross_tenant_get", lambda: self._blocked(lambda: sc.sec.rbac.get_role("iso-b", "iso-role")))
            probe("privacy.summary.excludes_other_tenant", lambda: self._blocked(lambda: [a for a in sc.privacy.summary(u["b_student"])["areas"] if a["total"]]))
            probe("student.cannot_use_staff_permission", lambda: (not u["a_student"].can("ins.approve"), "student lacks ins.approve"))
            self._administration_probes(sc, u, probe, conv)
            probe("tenant.suspended_blocks_access", lambda: self._suspended(sc, u))
        finally:
            sc.db.close()
        passed = sum(r.passed for r in results)
        return {"ran_at": now(), "duration_ms": round((time.perf_counter() - t0) * 1000, 1), "probes": [r.to_dict() for r in results], "passed": passed, "failed": len(results) - passed, "total": len(results),
                "ok": passed == len(results) and bool(results), "scope": "scratch in-memory instance; live data untouched"}

    def _administration_probes(self, sc, u, probe, conv) -> None:
        """ADM and OPS: the administration module reads across many tables, so each reader and writer is tried from the other institution's administrator."""
        if getattr(sc, "adm", None) is None:
            return
        adm, a, b = sc.adm, u["a_admin"], u["b_admin"]
        ids_a = {p.user_id for k, p in u.items() if k.startswith("a_")}
        adm.users.add_note(a, u["a_student"].user_id, "isolation probe note")
        mod = adm.moderation.report(u["a_student"], conv["id"], reason="isolation probe report", category="other")["id"]
        adm.prompts.create(a, "iso.prompt", "An isolation probe prompt body for college A.")
        adm.evaluations.save_suite(a, "iso-suite", [{"id": "a", "prompt": "q", "checks": [{"type": "contains", "value": "x"}]}])
        rep = adm.reports.build(a, "weekly")["id"]
        win = adm.maintenance.schedule(a, title="Iso notice", message="Isolation probe notice for college A only.", starts_at=time.time() + 7200, ends_at=time.time() + 10800, mode="notice")["id"]
        adm.configuration.set(a, "adm.reports_keep", 7, "isolation probe setting for college A")
        adm.config.build(a, ["config"])
        sc.db.insert("model_calls", {"tenant_id": "iso-a", "user_id": u["a_student"].user_id, "model_id": "m", "provider_id": "p", "task": "chat", "tokens_in": 1, "tokens_out": 1, "latency_ms": 5.0, "ttft_ms": 1.0, "cost": 0.0, "ok": 0,
                                     "error": "isolation probe failure A", "created_at": time.time()})
        probe("adm.users.cross_tenant_list", lambda: self._blocked(lambda: [x for x in adm.users.list(b)["users"] if x["id"] in ids_a]))
        probe("adm.users.cross_tenant_get", lambda: self._blocked(lambda: adm.users.get(b, u["a_student"].user_id)))
        probe("adm.users.cross_tenant_update", lambda: self._blocked(lambda: adm.users.update(b, u["a_student"].user_id, role="admin", reason="isolation probe takeover")))
        probe("adm.users.cross_tenant_note", lambda: self._blocked(lambda: adm.users.notes(b, u["a_student"].user_id)))
        probe("adm.moderation.cross_tenant_queue", lambda: self._blocked(lambda: adm.moderation.queue("iso-b")))
        probe("adm.moderation.cross_tenant_view", lambda: self._blocked(lambda: adm.moderation.view(b, mod, "isolation probe reading")))
        probe("adm.prompts.cross_tenant_get", lambda: self._blocked(lambda: adm.prompts.get("iso-b", "iso.prompt")))
        probe("adm.evaluations.cross_tenant_suite", lambda: self._blocked(lambda: adm.evaluations.suite("iso-b", "iso-suite")))
        probe("adm.reports.cross_tenant_get", lambda: self._blocked(lambda: adm.reports.get("iso-b", rep)))
        probe("adm.maintenance.cross_tenant_get", lambda: self._blocked(lambda: adm.maintenance.get("iso-b", win)))
        probe("adm.maintenance.cross_tenant_list", lambda: self._blocked(lambda: adm.maintenance.list("iso-b")))
        probe("adm.config.cross_tenant_value", lambda: (adm.configuration.get("iso-b", "adm.reports_keep")["value"] != 7, "college B still sees its own value"))
        probe("adm.config.cross_tenant_exports", lambda: self._blocked(lambda: adm.config.history("iso-b")))
        probe("adm.logs.cross_tenant_model_errors", lambda: self._blocked(lambda: adm.logs.search("iso-b", sources=["model"])["entries"]))
        probe("adm.dashboards.cross_tenant_errors", lambda: self._blocked(lambda: adm.dashboards.errors("iso-b", 24)["top_model_errors"]))
        probe("adm.backups.refused_to_other_college", lambda: self._blocked(lambda: adm.backups.inventory("iso-b")))
        probe("adm.maintenance.full_window_refused", lambda: self._blocked(lambda: adm.maintenance.emergency(b, message="Closing the whole installation.", expected_minutes=30, reason="isolation probe denial of service")))

    @staticmethod
    def _suspended(sc, u) -> tuple[bool, str]:
        sc.tenants.set_status("iso-b", "suspended")
        try:
            sc.gateway.admit(u["b_student"], "GET /probe", None, permission="chat.use")
        except Forbidden:
            return True, "suspended tenant refused at the gateway"
        finally:
            sc.tenants.set_status("iso-b", "active")
        return False, "suspended tenant was admitted"
