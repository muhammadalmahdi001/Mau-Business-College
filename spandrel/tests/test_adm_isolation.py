"""Another college sharing the installation: every ADM reader and writer is scoped to its own tenant, and everything that describes the whole installation is closed to it (ADM001-ADM030, OPS views)."""
import time
import unittest

from silas.errors import Conflict, Forbidden, NotFound, ValidationError
from tests.adm_base import AdmBase
from tests.test_api import Client


class Isolation(AdmBase):
    def setUp(self):
        super().setUp()
        self.app.tenants.ensure("college-b", "College B")
        mk = lambda role, ext: self.app.users.principal(self.app.users.upsert_external("college-b", ext, role=role, email=f"{ext}@b.test", display_name=ext)["id"])
        self.b_admin, self.b_reg, self.b_student = mk("admin", "b-admin"), mk("registrar", "b-reg"), mk("student", "b-stu")
        self.bc = {n: Client(self.wsgi, self.app.tokens.issue(p)) for n, p in (("admin", self.b_admin), ("reg", self.b_reg), ("student", self.b_student))}
        self.tb = "college-b"
        self.a_student = self.u["student"]

    def test_people_are_invisible_and_untouchable_across_colleges(self):
        U = self.h.users
        self.assertEqual(U.list(self.b_admin)["total"], 3)
        self.assertEqual({x["id"] for x in U.list(self.b_admin)["users"]} & {p.user_id for p in self.u.values()}, set())
        self.assertEqual(U.stats(self.tb)["administrators"], 1)
        for call in (lambda: U.get(self.b_admin, self.a_student.user_id), lambda: U.update(self.b_admin, self.a_student.user_id, role="admin", reason="takeover attempt here"),
                     lambda: U.add_note(self.b_admin, self.a_student.user_id, "a note"), lambda: U.preview_role(self.b_admin, self.a_student.user_id, "staff")):
            with self.assertRaises(NotFound):
                call()
        res = U.bulk(self.b_admin, [self.a_student.user_id], action="status", value="inactive", reason="cross tenant bulk", dry_run=False)
        self.assertEqual((res["applied"], res["skipped"][0]["reason"]), ([], "user not found"))
        self.assertEqual(self.app.db.scalar("SELECT status FROM users WHERE id=?", [self.a_student.user_id]), "active")
        self.assertEqual({x["id"] for x in U.dormant(self.tb, 0)} - {self.b_admin.user_id, self.b_reg.user_id, self.b_student.user_id}, set())

    def test_usage_cost_performance_and_errors_only_count_the_colleges_own_data(self):
        self.meter("student", n=5)
        self.call("student", cost=2.0)
        self.call("student", ok=0, error="secret failure text of college A")
        D = self.h.dashboards
        self.assertEqual(D.usage(self.tb, 7)["requests"], 0)
        self.assertEqual(D.cost(self.tb, 30)["total_cost"], 0)
        self.assertEqual(D.errors(self.tb, 24)["model_errors"], 0)
        self.assertNotIn("secret failure", str(D.errors(self.tb, 24)))
        self.assertEqual(D.performance(self.tb, 24)["models"], [])
        self.assertEqual(D.overview(self.tb)["people"]["total"], 3)
        self.assertEqual(D.overview(self.tb)["ai_last_24h"]["calls"], 0)

    def test_installation_wide_data_is_hidden_from_other_colleges(self):
        try:
            raise RuntimeError("platform exception mentioning college A internals")
        except RuntimeError as exc:
            self.app.exceptions.capture(exc, {})
        self.app.db.insert("jobs", {"kind": "secret.job", "payload": "{}", "status": "failed", "run_at": time.time(), "attempts": 3, "max_attempts": 3, "created_at": time.time(), "finished_at": time.time(), "error": "college A data in error"})
        self.app.health.run_all()
        D = self.h.dashboards
        self.assertGreater(len(D.errors(self.t, 24)["exceptions"]), 0)                    # the operator sees them
        e = D.errors(self.tb, 24)
        self.assertEqual((e["exceptions"], e["failed_jobs"], e["open_exceptions"]), ([], [], 0))
        h = D.service_health(self.tb)
        self.assertEqual((h["overall"], h["services"], h["queue"]), ("n/a", [], {}))
        with self.assertRaises(Forbidden):
            D.set_exception_status(self.b_admin, 1, "resolved")
        logs = self.h.logs.search(self.tb, min_level="debug")
        self.assertEqual({x["source"] for x in logs["entries"]} - {"audit"}, set())
        self.assertNotIn("college A", str(logs))
        self.assertIn("exception", {x["source"] for x in self.h.logs.search(self.t, min_level="debug")["entries"]})

    def test_logs_audit_and_signatures_do_not_cross_colleges(self):
        self.call("student", ok=0, error="timeout talking to provider for college A")
        self.app.audit.record("adm.user.update", actor="a-admin", tenant_id=self.t, target="usr_1")
        self.app.audit.record("platform.event", actor="system", tenant_id=None, target="global")
        L = self.h.logs
        self.assertEqual(L.search(self.tb, sources=["model"])["entries"], [])
        self.assertEqual(L.signatures(self.tb)["groups"], 0)
        self.assertEqual(L.trace(self.tb, "usr_1")["entries"], [])
        self.assertEqual([e for e in L.search(self.tb, sources=["audit"], min_level="debug")["entries"] if e["target"] in ("usr_1", "global")], [])
        self.assertTrue([e for e in L.search(self.t, sources=["audit"], min_level="debug")["entries"] if e["target"] == "global"])       # the operator sees platform events
        self.assertEqual(L.burst(self.tb)["recent"], 0)

    def test_moderation_notes_prompts_and_evaluations_belong_to_one_college(self):
        cid, mids = self.conversation("student")
        mod = self.h.moderation.report(self.a_student, cid, reason="a problem worth reviewing", category="unsafe")["id"]
        self.h.prompts.create(self.u["admin"], "tone", "Be brief and polite when answering students.")
        self.h.evaluations.save_suite(self.u["admin"], "mine", [{"id": "a", "prompt": "q", "checks": [{"type": "contains", "value": "x"}]}])
        self.assertEqual(self.h.moderation.queue(self.tb), [])
        self.assertEqual(self.h.moderation.stats(self.tb)["reports"], 0)
        with self.assertRaises(NotFound):
            self.h.moderation.view(self.b_admin, mod, "reading someone else's report")
        with self.assertRaises(NotFound):
            self.h.moderation.decide(self.b_admin, mod, "dismiss")
        with self.assertRaises(NotFound):
            self.h.moderation.report(self.b_student, cid, reason="reporting a chat that is not mine")
        self.assertEqual(self.h.prompts.list(self.tb), [])
        for call in (lambda: self.h.prompts.get(self.tb, "tone"), lambda: self.h.prompts.render(self.tb, "tone", {}), lambda: self.h.prompts.approve(self.b_admin, "tone")):
            with self.assertRaises(NotFound):
                call()
        self.assertEqual(self.h.prompts.active(self.tb, "tone", "DEFAULT"), "DEFAULT")
        self.h.prompts.create(self.b_admin, "tone", "College B has its own wording here.")           # the same key can exist in both colleges
        self.assertIsNone(self.h.prompts.get(self.tb, "tone")["body"])
        self.assertNotIn("mine", [s["name"] for s in self.h.evaluations.suites(self.tb)])
        with self.assertRaises(NotFound):
            self.h.evaluations.suite(self.tb, "mine")
        with self.assertRaises(NotFound):
            self.h.evaluations.run(self.b_admin, "mine", self.chat["id"])

    def test_knowledge_models_keys_and_providers_are_scoped(self):
        self.assertEqual(self.h.knowledge.dashboard(self.tb)["documents"], 0)
        self.assertEqual(self.h.providers.overview(self.tb)["providers"], [])
        self.assertEqual(self.h.model_config.dashboard(self.tb)["tasks"], [])
        self.assertEqual(self.h.keys.list(self.tb)["keys"], [])
        for call in (lambda: self.h.providers.update(self.b_admin, self.prov["id"], priority=1), lambda: self.h.keys.store(self.b_admin, self.prov["id"], "sk-attacker-key-123456"),
                     lambda: self.h.keys.revoke(self.b_admin, self.prov["id"]), lambda: self.h.model_config.set_enabled(self.b_admin, self.chat["id"], False),
                     lambda: self.h.model_config.update_model(self.b_admin, self.chat["id"], max_output=1)):
            with self.assertRaises(NotFound):
                call()
        self.assertTrue(self.app.model_registry.get_model(self.chat["id"])["enabled"])
        self.assertEqual(self.app.db.scalar("SELECT COUNT(*) FROM provider_keys WHERE provider_id=? AND active=1", [self.prov["id"]]), 1)

    def test_feature_switches_and_settings_are_per_college(self):
        self.h.modules.deactivate(self.b_admin, "adm.prompts", reason="college B turns prompts off")
        self.assertFalse(self.app.features.is_enabled("adm.prompts", self.tb))
        self.assertTrue(self.app.features.is_enabled("adm.prompts", self.t))
        self.assertEqual(self.h.modules.history(self.t, "adm.prompts"), [])
        self.h.configuration.set(self.u["admin"], "adm.reports_keep", 5, "college A keeps five reports")
        self.assertEqual(self.h.configuration.get(self.tb, "adm.reports_keep")["value"], 24)
        self.assertEqual(self.h.configuration.list(self.tb, changed_only=True)["total"], 0)
        self.assertEqual(self.h.configuration.recent_changes(self.tb), [])
        self.h.configuration.set(self.b_admin, "adm.reports_keep", 9, "college B keeps nine reports")
        self.assertEqual(self.app.config.get("adm.reports_keep", self.t), 5)

    def test_exports_reports_and_maintenance_notices_stay_inside_the_college(self):
        self.h.config.build(self.u["admin"], ["config", "features"])
        rep = self.h.reports.build(self.u["admin"], "weekly")
        notice = self.h.maintenance.schedule(self.u["admin"], title="College A upgrade", message="College A is upgrading its portal link.", starts_at=time.time() + 2 * 86400, ends_at=time.time() + 2 * 86400 + 3600)
        self.assertEqual(self.h.config.history(self.tb), [])
        self.assertEqual(self.h.reports.list(self.tb), [])
        with self.assertRaises(NotFound):
            self.h.reports.get(self.tb, rep["id"])
        self.assertEqual(self.h.maintenance.list(self.tb), [])
        self.assertEqual(self.h.maintenance.upcoming(self.tb, 500), [])
        self.assertIsNone(self.h.maintenance.current(self.tb))
        for call in (lambda: self.h.maintenance.get(self.tb, notice["id"]), lambda: self.h.maintenance.cancel(self.b_admin, notice["id"], "cancelling someone else's"),
                     lambda: self.h.maintenance.extend(self.b_admin, notice["id"], 10, "extending someone else's")):
            with self.assertRaises(NotFound):
                call()
        built = self.h.reports.build(self.b_admin, "weekly")
        self.assertEqual(built["metrics"]["requests"], 0)
        self.assertEqual(built["sections"]["backups"]["verdict"], "n/a")
        self.assertEqual(built["sections"]["dependencies"]["verdict"], "n/a")
        self.assertNotIn("register", built["sections"])

    def test_whole_installation_functions_are_closed_to_other_colleges(self):
        self.h.backups.run(self.u["admin"], ["database"])
        bid = self.app.db.scalar("SELECT id FROM sec_backups LIMIT 1")
        B = self.h.backups
        for call in (lambda: B.inventory(self.tb), lambda: B.status(self.tb), lambda: B.run(self.b_admin), lambda: B.verify(self.b_admin, bid), lambda: B.drill(self.b_admin, bid), lambda: B.runbook(self.b_admin, bid),
                     lambda: B.retention(self.b_admin, apply=True), lambda: B.runs(self.tb), lambda: B.nightly(self.tb)):
            with self.assertRaises(Forbidden):
                call()
        M = self.h.maintenance
        with self.assertRaises(Forbidden):
            M.schedule(self.b_admin, title="Close everyone", message="Closing the entire installation now.", starts_at=time.time() + 3 * 86400, ends_at=time.time() + 3 * 86400 + 3600)
        with self.assertRaises(Forbidden):
            M.emergency(self.b_admin, message="Closing the entire installation now.", expected_minutes=60, reason="attempting a denial of service")
        self.assertFalse(self.app.maintenance.active())
        w = M.schedule(self.b_admin, title="College B notice", message="College B is changing timetable data.", starts_at=time.time() + 2 * 3600, ends_at=time.time() + 3 * 3600, mode="notice")
        self.app.db.execute("UPDATE adm_maintenance SET starts_at=?, ends_at=? WHERE id=?", [time.time() - 60, time.time() + 600, w["id"]])
        M.tick()
        self.assertEqual(M.current(self.tb)["id"], w["id"])
        self.assertFalse(self.app.maintenance.active())                                       # a notice never closes the installation
        pre = M.preflight(self.tb)
        self.assertNotIn("recent backup", [c["check"] for c in pre["checks"]])
        for call in (lambda: self.h.status.summary(self.tb), lambda: self.h.status.blockers(self.tb), lambda: self.h.status.drift(self.tb)):
            with self.assertRaises(Forbidden):
                call()
        self.assertEqual(self.h.config.build(self.b_admin, ["schedules"])["bundle"]["sections"]["schedules"], {})

    def test_over_http_the_other_colleges_admin_gets_403_on_installation_wide_and_ops_routes_and_404_on_foreign_ids(self):
        a, b = self.c["admin"], self.bc["admin"]
        for path in ("/adm/backups", "/adm/backups/status", "/adm/dependencies", "/adm/dependencies/packages", "/adm/register/summary", "/ops/overview", "/ops/logs", "/ops/alerts", "/ops/migrations", "/ops/scaling/nodes", "/ops/deployment/live",
                     "/ops/readiness/history", "/ops/dr/scenarios", "/ops/metrics", "/ops/resources"):
            self.assertEqual(b.get(path)["status"], 403, path)
            self.assertNotEqual(a.get(path)["status"], 403, path)
        self.assertEqual(b.post("/adm/maintenance/emergency", {"message": "Close everything now please.", "expected_minutes": 30, "reason": "a denial of service attempt"})["status"], 403)
        self.assertEqual(b.post("/ops/loadtests", {"scenario": "smoke", "users": 2, "duration_s": 1})["status"], 403)
        self.assertEqual(b.post("/ops/migrations/rollback", {"target": 1, "confirm": "DROP DATA"})["status"], 403)
        self.assertEqual(b.get(f"/adm/users/{self.a_student.user_id}")["status"], 404)
        self.assertEqual(b.call("PATCH", f"/adm/users/{self.a_student.user_id}", {"role": "admin", "reason": "takeover attempt here"})["status"], 404)
        self.assertEqual(self.ok(b.get("/adm/users"))["total"], 3)
        self.assertEqual(self.ok(b.get("/adm/overview"))["people"]["total"], 3)
        self.assertEqual(b.get("/adm/maintenance/notice")["status"], 200)

    def test_the_platform_isolation_tester_now_probes_administration(self):
        res = self.app.sec.tenant_tests.run()
        adm = [p for p in res["probes"] if p["probe"].startswith("adm.")]
        self.assertGreaterEqual(len(adm), 8)
        self.assertEqual([p for p in res["probes"] if not p["passed"]], [])
        self.assertTrue(res["ok"])


if __name__ == "__main__":
    unittest.main()
