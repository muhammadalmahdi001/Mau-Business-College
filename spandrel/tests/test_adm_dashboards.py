"""ADM001 overview, ADM012 usage, ADM013 cost, ADM014 performance, ADM015 errors, ADM016 service health, ADM017 audit dashboards - computed from seeded platform tables."""
import time
import unittest

from tests.adm_base import DAY, AdmBase


class Dashboards(AdmBase):
    def test_ADM012_usage_counts_requests_people_modules_roles_and_fills_empty_days(self):
        self.meter("student", "chat.message", 6)
        self.meter("trainer", "edu.tutor", 2, age=2 * DAY)
        self.meter("student", "chat.message", 3, age=40 * DAY)       # outside the window
        d = self.h.dashboards.usage(self.t, 7)
        self.assertEqual(d["requests"], 8)
        self.assertEqual(d["active_people"], 2)
        self.assertEqual(d["by_module"], {"chat": 6, "edu": 2})
        self.assertEqual(d["by_role"], {"student": 6, "trainer": 2})
        self.assertEqual(len(d["daily"]), 7)
        self.assertEqual(sum(x["value"] for x in d["daily"]), 8)
        self.assertEqual(d["average_requests_per_active_person"], 4.0)

    def test_ADM012_window_is_bounded_and_empty_system_returns_zeroes_not_errors(self):
        d = self.h.dashboards.usage(self.t, 10_000)
        self.assertEqual((d["days"], d["requests"], d["average_requests_per_active_person"]), (90, 0, 0))

    def test_ADM013_cost_groups_by_model_task_and_projects_against_budget(self):
        for _ in range(4):
            self.call("student", cost=2.5)
        self.call("trainer", cost=0.0, task="embedding")
        self.app.config.set("models.monthly_budget", 12.0, tenant_id=self.t)
        d = self.h.dashboards.cost(self.t, 30)
        self.assertEqual(d["total_cost"], 10.0)
        self.assertEqual(d["by_task"]["chat"], 10.0)
        self.assertEqual(d["free_calls"], 1)
        b = d["budget"]
        self.assertEqual(b["percent_used"], 83.3)
        self.assertEqual(b["projected_month"], 10.0)
        self.assertIsNotNone(b["days_until_exhausted"])
        self.assertIn("stub-chat", d["by_model"])

    def test_ADM013_budget_exhausted_reports_zero_days_left(self):
        self.call("student", cost=20.0)
        self.app.config.set("models.monthly_budget", 10.0, tenant_id=self.t)
        self.assertEqual(self.h.dashboards.cost(self.t)["budget"]["days_until_exhausted"], 0)

    def test_ADM014_performance_percentiles_use_nearest_rank_and_ignore_failed_calls(self):
        for ms in (100, 200, 300, 400, 5000):
            self.call("student", latency=float(ms))
        self.call("student", latency=99999.0, ok=0, error="boom")
        d = self.h.dashboards.performance(self.t, 24)
        m = d["models"][0]
        self.assertEqual(m["calls"], 6)
        self.assertEqual(m["p50_ms"], 300.0)
        self.assertEqual(d["overall"]["p95_ms"], 5000.0)
        self.assertTrue(d["overall"]["slo_met"])
        self.app.config.set("adm.latency_slo_p95_ms", 1000, tenant_id=self.t)
        self.assertFalse(self.h.dashboards.performance(self.t, 24)["overall"]["slo_met"])
        self.assertEqual(d["slowest"][0]["latency_ms"], 5000.0)

    def test_ADM015_errors_group_messages_and_compute_rate(self):
        for _ in range(3):
            self.call("student", ok=0, error="timeout talking to provider")
        self.call("student", ok=1)
        d = self.h.dashboards.errors(self.t, 24)
        self.assertEqual((d["model_calls"], d["model_errors"], d["model_error_rate"]), (4, 3, 0.75))
        self.assertEqual(d["top_model_errors"], {"timeout talking to provider": 3})

    def test_ADM015_exception_status_changes_are_validated_and_audited(self):
        try:
            raise RuntimeError("kaboom")
        except RuntimeError as exc:
            self.app.exceptions.capture(exc, {"x": 1})
        eid = self.h.dashboards.errors(self.t, 24)["exceptions"][0]["id"]
        self.assertEqual(self.h.dashboards.set_exception_status(self.u["admin"], eid, "resolved", "fixed")["status"], "resolved")
        self.assertEqual(self.h.dashboards.errors(self.t, 24)["open_exceptions"], 0)
        from silas.errors import NotFound, ValidationError
        with self.assertRaises(ValidationError):
            self.h.dashboards.set_exception_status(self.u["admin"], eid, "deleted")
        with self.assertRaises(NotFound):
            self.h.dashboards.set_exception_status(self.u["admin"], 99999, "open")
        self.assertTrue(self.app.audit.search(tenant_id=self.t, action="adm.exception.status"))

    def test_ADM016_health_reports_overall_state_and_late_tasks(self):
        self.app.health.run_all()
        d = self.h.dashboards.service_health(self.t)
        self.assertIn(d["overall"], ("healthy", "degraded"))
        self.assertTrue(d["services"])
        self.app.db.execute("UPDATE scheduled_tasks SET enabled=1, next_run=? WHERE name=(SELECT name FROM scheduled_tasks LIMIT 1)", [time.time() - 7200])
        self.assertTrue(self.h.dashboards.service_health(self.t)["late_tasks"])
        self.assertEqual(self.h.dashboards.service_health(self.t)["overall"], "degraded")

    def test_ADM016_a_down_service_makes_the_whole_system_down(self):
        self.app.db.insert("health_checks", {"service": "zzz", "status": "down", "latency_ms": 1.0, "detail": "x", "checked_at": time.time()})
        self.assertEqual(self.h.dashboards.service_health(self.t)["overall"], "down")

    def test_ADM017_audit_dashboard_counts_privileged_and_denied_and_verifies_the_chain(self):
        before = self.h.dashboards.audit(self.t, 7)["privileged_actions"]
        self.app.audit.record("adm.user.update", actor="a", tenant_id=self.t)
        self.app.audit.record("sec.role.update", actor="a", tenant_id=self.t)
        self.app.audit.record("chat.send", actor="b", tenant_id=self.t, outcome="denied")
        d = self.h.dashboards.audit(self.t, 7)
        self.assertGreaterEqual(d["events"], 3)
        self.assertEqual(d["privileged_actions"] - before, 2)
        self.assertTrue(d["chain"]["ok"])
        self.assertGreater(d["denied_share"], 0)
        self.assertTrue(d["by_area"]["adm"] >= 1)

    def test_ADM001_overview_gathers_people_ai_modules_pending_work_and_what_needs_attention(self):
        self.call("student", cost=0.5)
        self.call("student", ok=0, error="x")
        cid, mids = self.conversation("student")
        self.h.moderation.report(self.u["student"], cid, reason="this looks unsafe", category="unsafe")
        d = self.h.dashboards.overview(self.t)
        self.assertEqual(d["people"]["total"], 6)
        self.assertEqual(d["people"]["by_role"]["admin"], 2)
        self.assertEqual(d["ai_last_24h"]["calls"], 2)
        self.assertEqual(d["ai_last_24h"]["success_rate"], 0.5)
        self.assertEqual(d["awaiting_decision"]["moderation"], 1)
        self.assertIn("1 reported conversation(s) to review", d["attention"])
        self.assertGreaterEqual(d["modules"]["total"], 14)
        self.assertIsNone(d["maintenance"])

    def test_ADM001_overview_shows_an_active_maintenance_window(self):
        self.h.maintenance.emergency(self.u["admin"], message="Fixing the database now", expected_minutes=20, reason="disk problem found")
        self.assertEqual(self.h.dashboards.overview(self.t)["maintenance"]["title"], "Emergency maintenance")


if __name__ == "__main__":
    unittest.main()
