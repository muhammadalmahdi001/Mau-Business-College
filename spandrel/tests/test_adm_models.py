"""ADM006 provider management, ADM007 model configuration, ADM008 API key administration, ADM022 model evaluation."""
import time
import unittest

from silas.errors import Conflict, NotFound, ValidationError
from tests.adm_base import AdmBase


class Providers(AdmBase):
    def test_ADM006_overview_combines_models_keys_calls_and_data_handling(self):
        for _ in range(12):
            self.call("student", ok=1)
        for _ in range(3):
            self.call("student", ok=0, error="x")
        pv = self.h.providers.overview(self.t)["providers"][0]
        self.assertEqual(pv["name"], "stub")
        self.assertEqual((pv["models"], pv["models_enabled"]), (2, 2))
        self.assertEqual(pv["keys"]["active"], 1)
        self.assertEqual(pv["last_7_days"]["calls"], 15)
        self.assertEqual(pv["last_7_days"]["success_rate"], 0.8)
        self.assertEqual(pv["circuit"], "closed")
        self.assertIn("no data-handling record (see security > providers)", pv["warnings"])

    def test_ADM006_warns_when_success_rate_is_low_or_a_key_is_missing(self):
        for _ in range(10):
            self.call("student", ok=0, error="x")
        self.app.model_keys.revoke(self.t, self.prov["id"])
        pv = self.h.providers.overview(self.t)["providers"][0]
        self.assertIn("enabled but has no active API key", pv["warnings"])
        self.assertIn("success rate below 80% in the last 7 days", pv["warnings"])

    def test_ADM006_cannot_switch_off_the_only_enabled_provider_without_confirming(self):
        with self.assertRaises(ValidationError):
            self.h.providers.update(self.u["admin"], self.prov["id"], enabled=False)
        res = self.h.providers.update(self.u["admin"], self.prov["id"], enabled=False, allow_none=True)
        self.assertFalse(res["enabled"])

    def test_ADM006_update_validates_and_scopes_to_tenant(self):
        self.assertEqual(self.h.providers.update(self.u["admin"], self.prov["id"], priority=7)["priority"], 7)
        with self.assertRaises(NotFound):
            self.h.providers.update(self.u["admin"], "prv_nope", priority=1)
        with self.assertRaises(ValidationError):
            self.h.providers.update(self.u["admin"], self.prov["id"], data_policy="nonsense")


class Models(AdmBase):
    def test_ADM007_dashboard_groups_by_task_and_flags_single_points_of_failure(self):
        d = self.h.model_config.dashboard(self.t)
        tasks = {t["task"]: t for t in d["tasks"]}
        self.assertTrue(tasks["chat"]["single_point_of_failure"])
        self.assertEqual(d["missing_required_tasks"], [])
        self.assertEqual(tasks["chat"]["models"][0]["price_per_1k"], {"in": 0.001, "out": 0.002})
        self.assertIn("chat", d["capability_matrix"])

    def test_ADM007_cannot_disable_the_last_chat_or_embedding_model(self):
        with self.assertRaises(ValidationError):
            self.h.model_config.set_enabled(self.u["admin"], self.chat["id"], False)
        with self.assertRaises(ValidationError):
            self.h.model_config.set_enabled(self.u["admin"], self.emb["id"], False)
        second = self.app.model_registry.register_model(self.t, self.prov["id"], "stub-chat-2", task="chat", capabilities=["chat"], context_window=4096, max_output=512)
        self.assertFalse(self.h.model_config.set_enabled(self.u["admin"], self.chat["id"], False)["enabled"])
        self.assertTrue(self.app.model_registry.get_model(second["id"])["enabled"])

    def test_ADM007_limits_and_prices_are_range_checked(self):
        with self.assertRaises(ValidationError):
            self.h.model_config.update_model(self.u["admin"], self.chat["id"], context_window=0)
        with self.assertRaises(ValidationError):
            self.h.model_config.update_model(self.u["admin"], self.chat["id"], cost_in_per_1k=-1)
        out = self.h.model_config.update_model(self.u["admin"], self.chat["id"], cost_in_per_1k=0.5, max_output=2048)
        self.assertEqual((out["cost_in_per_1k"], out["max_output"]), (0.5, 2048))
        with self.assertRaises(NotFound):
            self.h.model_config.update_model(self.u["admin"], "mdl_nope", max_output=1)

    def test_ADM007_missing_required_task_is_reported(self):
        self.app.model_registry.set_enabled(self.emb["id"], False)
        self.assertEqual(self.h.model_config.dashboard(self.t)["missing_required_tasks"], ["embedding"])


class Keys(AdmBase):
    def test_ADM008_values_are_never_listed_only_fingerprints_age_and_expiry(self):
        self.h.keys.store(self.u["admin"], self.prov["id"], "sk-super-secret-value-123456", label="2026 key", expires_at=time.time() + 5 * 86400)
        out = self.h.keys.list(self.t)
        self.assertNotIn("super-secret", str(out))
        active = [k for k in out["keys"] if k["active"]]
        self.assertEqual(len(active), 1)
        self.assertLess(active[0]["expires_in_days"], 5.1)
        self.assertEqual(len(self.h.keys.expiring(self.t, 14)), 1)

    def test_ADM008_storing_a_new_key_deactivates_the_old_one_and_is_audited_without_the_value(self):
        self.h.keys.store(self.u["admin"], self.prov["id"], "sk-second-key-abcdefgh")
        keys = self.h.keys.list(self.t)["keys"]
        self.assertEqual(sum(1 for k in keys if k["active"]), 1)
        events = self.app.audit.search(tenant_id=self.t, action="adm.key.store")
        self.assertTrue(events)
        self.assertNotIn("sk-second", str([e["detail"] for e in events]))

    def test_ADM008_rejects_short_keys_past_expiry_and_unknown_providers(self):
        with self.assertRaises(ValidationError):
            self.h.keys.store(self.u["admin"], self.prov["id"], "short")
        with self.assertRaises(ValidationError):
            self.h.keys.store(self.u["admin"], self.prov["id"], "sk-long-enough-key-1", expires_at=time.time() - 10)
        with self.assertRaises(NotFound):
            self.h.keys.store(self.u["admin"], "prv_nope", "sk-long-enough-key-1")

    def test_ADM008_expired_and_old_keys_are_flagged_and_revoke_works_once(self):
        self.app.db.execute("UPDATE provider_keys SET expires_at=?, created_at=? WHERE provider_id=?", [time.time() - 60, time.time() - 200 * 86400, self.prov["id"]])
        out = self.h.keys.list(self.t)
        self.assertEqual(len(out["expired"]), 1)
        self.assertEqual(len(out["needs_rotation"]), 1)
        self.assertEqual(self.h.keys.revoke(self.u["admin"], self.prov["id"])["revoked"], 1)
        with self.assertRaises(NotFound):
            self.h.keys.revoke(self.u["admin"], self.prov["id"])


class Evaluation(AdmBase):
    def reply(self, text):
        self.stub.state.responder = lambda messages, model="": text

    def test_ADM022_check_types_are_deterministic(self):
        from silas.adm.evaluation import apply_check
        self.assertEqual(apply_check({"type": "contains", "value": "NAIROBI"}, "It is Nairobi."), (True, "expected to contain 'NAIROBI'"))
        self.assertFalse(apply_check({"type": "max_chars", "value": 5}, "too long")[0])
        self.assertTrue(apply_check({"type": "json_keys", "value": ["a"]}, '```json\n{"a": 1}\n```')[0])
        self.assertFalse(apply_check({"type": "json_valid"}, "{broken")[0])
        self.assertTrue(apply_check({"type": "language_swahili"}, "Habari, asante na karibu")[0])
        self.assertFalse(apply_check({"type": "regex", "value": r"^\d+$"}, "12 apples")[0])
        self.assertFalse(apply_check({"type": "bogus"}, "x")[0])

    def test_ADM022_suite_validation_rejects_bad_cases(self):
        ev = self.h.evaluations
        for bad in ([], [{"prompt": "", "checks": [{"type": "contains", "value": "x"}]}], [{"prompt": "p", "checks": []}], [{"prompt": "p", "checks": [{"type": "wat"}]}],
                    [{"id": "a", "prompt": "p", "checks": [{"type": "contains", "value": "x"}]}, {"id": "a", "prompt": "q", "checks": [{"type": "contains", "value": "x"}]}],
                    [{"prompt": "p", "checks": [{"type": "regex", "value": "("}]}]):
            with self.assertRaises(ValidationError):
                ev.validate_cases(bad)
        with self.assertRaises(ValidationError):
            ev.save_suite(self.u["admin"], "Bad Name", [{"prompt": "p", "checks": [{"type": "contains", "value": "x"}]}])

    def test_ADM022_run_scores_cases_records_the_run_and_supports_the_gate(self):
        self.reply("The answer is 144 exactly.")
        self.h.evaluations.save_suite(self.u["admin"], "maths", [{"id": "a", "prompt": "12*12?", "checks": [{"type": "contains", "value": "144"}]},
                                                                  {"id": "b", "prompt": "13*13?", "checks": [{"type": "contains", "value": "169"}]}])
        res = self.h.evaluations.run(self.u["admin"], "maths", self.chat["id"])
        self.assertEqual((res["passed"], res["total"], res["score"]), (1, 2, 0.5))
        self.assertEqual([c["passed"] for c in res["results"]], [True, False])
        self.assertIn("expected to contain '169'", res["results"][1]["failures"][0])
        self.assertFalse(self.h.evaluations.gate(self.t, "maths", self.chat["id"], 0.8)["cleared"])
        self.assertTrue(self.h.evaluations.gate(self.t, "maths", self.chat["id"], 0.5)["cleared"])
        self.assertEqual(len(self.h.evaluations.history(self.t, suite="maths")), 1)
        self.assertEqual(self.h.evaluations.gate(self.t, "nope", self.chat["id"])["cleared"], False)

    def test_ADM022_regressions_show_what_used_to_pass_and_now_fails(self):
        self.h.evaluations.save_suite(self.u["admin"], "reg", [{"id": "a", "prompt": "q", "checks": [{"type": "contains", "value": "yes"}]}])
        self.reply("yes indeed")
        self.h.evaluations.run(self.u["admin"], "reg", self.chat["id"])
        self.reply("no way")
        self.h.evaluations.run(self.u["admin"], "reg", self.chat["id"])
        self.assertEqual(self.h.evaluations.regressions(self.t, "reg", self.chat["id"])["newly_failing"], ["a"])
        self.assertFalse(self.h.evaluations.regressions(self.t, "nosuch", self.chat["id"])["comparable"])

    def test_ADM022_suite_task_must_match_model_task_and_model_errors_fail_the_case(self):
        with self.assertRaises(Conflict):
            self.h.evaluations.run(self.u["admin"], "basic-qa", self.emb["id"])
        self.stub.state.fail_next = 5
        self.h.evaluations.save_suite(self.u["admin"], "one", [{"id": "a", "prompt": "q", "checks": [{"type": "contains", "value": "x"}]}])
        res = self.h.evaluations.run(self.u["admin"], "one", self.chat["id"])
        self.stub.state.fail_next = 0
        self.assertEqual(res["passed"], 0)
        self.assertTrue(res["results"][0]["failures"][0].startswith("model error"))

    def test_ADM022_compare_ranks_models_and_dashboard_lists_unevaluated_ones(self):
        second = self.app.model_registry.register_model(self.t, self.prov["id"], "stub-chat", task="chat", capabilities=["chat"], context_window=4096, max_output=512, version="2")
        self.reply("144")
        self.h.evaluations.save_suite(self.u["admin"], "cmp", [{"id": "a", "prompt": "q", "checks": [{"type": "contains", "value": "144"}]}])
        out = self.h.evaluations.compare(self.u["admin"], "cmp", [self.chat["id"], second["id"]])
        self.assertEqual(len(out["ranking"]), 2)
        self.assertEqual(out["disagreements"], [])
        with self.assertRaises(ValidationError):
            self.h.evaluations.compare(self.u["admin"], "cmp", [self.chat["id"]])
        self.assertEqual(self.h.evaluations.dashboard(self.t)["never_evaluated"], [])


if __name__ == "__main__":
    unittest.main()
