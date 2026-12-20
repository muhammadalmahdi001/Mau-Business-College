"""ADM002 system configuration: schema validation, effective values and sources, sensitive-setting confirmation, batches, rollback, consistency checks."""
import unittest

from silas.core.security import Principal
from silas.errors import Conflict, Forbidden, NotFound, ValidationError
from tests.adm_base import AdmBase


class Configuration(AdmBase):
    def setUp(self):
        super().setUp()
        self.C = self.h.configuration

    def test_ADM002_every_default_has_a_schema_and_curated_rules_cover_the_important_keys(self):
        sch = self.C.schema()
        self.assertEqual(set(self.app.config.defaults) - set(sch), set())
        self.assertEqual(sch["sec.output_mode"]["choices"], ["redact", "block", "warn"])
        self.assertTrue(sch["sec.prompt_retention_days"]["sensitive"])
        self.assertFalse(sch["adm.backup_rpo_hours"]["sensitive"])
        self.assertTrue(sch["agt.allow_self_approval"]["sensitive"])
        self.assertEqual(sch["web.max_per_domain"]["type"], "int")
        self.assertEqual(sch["adm.maint_blackouts"]["type"], "list")

    def test_ADM002_validation_refuses_wrong_types_ranges_choices_unknown_keys_and_secrets(self):
        V = self.C.validate
        for key, bad in (("adm.backup_rpo_hours", "ten"), ("adm.backup_rpo_hours", 0), ("adm.backup_rpo_hours", 99999), ("adm.backup_rpo_hours", 2.5), ("adm.backup_rpo_hours", True),
                         ("adm.backup_auto", "yes"), ("sec.output_mode", "ignore"), ("adm.maint_blackouts", {"a": 1}), ("web.domain_trust", [1]), ("adm.log_burst_factor", 1.0)):
            with self.assertRaises(ValidationError, msg=f"{key}={bad!r}"):
                V(key, bad)
        self.assertEqual(V("adm.backup_rpo_hours", 30.0)["value"], 30)
        self.assertEqual(V("adm.log_burst_factor", 2)["value"], 2)
        with self.assertRaises(ValidationError) as cm:
            V("adm.backup_rpo_hour", 5)
        self.assertEqual(cm.exception.detail["did_you_mean"][0], "adm.backup_rpo_hours")
        with self.assertRaises(ValidationError):
            V("custom.api_key", "abc")
        with self.assertRaises(ValidationError):
            V("adm.maint_blackouts", [{"start": 1, "end": 2, "reason": "r", "password": "x"}])
        with self.assertRaises(ValidationError):
            V("custom.opts", {"nested": {"client_secret": "x"}})
        self.assertIsNone(V("custom.anything", {"free": "form"})["schema"])

    def test_ADM002_list_shows_effective_value_source_version_and_who_changed_it(self):
        self.C.set(self.u["admin"], "adm.backup_rpo_hours", 48, "backups run every other day now")
        e = next(s for s in self.C.list(self.t)["settings"] if s["key"] == "adm.backup_rpo_hours")
        self.assertEqual((e["value"], e["default"], e["source"], e["version"]), (48, 26, "college override", 1))
        self.assertEqual((e["changed_by"], e["reason"], e["is_default"]), (self.u["admin"].user_id, "backups run every other day now", False))
        untouched = next(s for s in self.C.list(self.t)["settings"] if s["key"] == "adm.reports_keep")
        self.assertEqual((untouched["source"], untouched["version"]), ("default", None))
        self.assertEqual([s["key"] for s in self.C.list(self.t, changed_only=True)["settings"]], ["adm.backup_rpo_hours"])
        self.assertTrue(all(s["area"] == "adm" for s in self.C.list(self.t, area="adm")["settings"]))
        self.assertTrue(self.C.list(self.t, q="notice")["total"] >= 2)
        self.assertTrue(all(s["sensitive"] for s in self.C.list(self.t, sensitive=True)["settings"]))

    def test_ADM002_installation_wide_values_are_reported_as_such(self):
        self.app.config.set("adm.reports_keep", 12, tenant_id="*", actor="ops", reason="install")
        e = self.C.get(self.t, "adm.reports_keep")
        self.assertEqual((e["value"], e["source"]), (12, "installation-wide"))

    def test_ADM002_a_change_needs_a_reason_and_an_unchanged_value_is_a_no_op(self):
        with self.assertRaises(ValidationError):
            self.C.set(self.u["admin"], "adm.reports_keep", 10, "no")
        self.assertTrue(self.C.set(self.u["admin"], "adm.reports_keep", 10, "keep fewer reports")["changed"])
        again = self.C.set(self.u["admin"], "adm.reports_keep", 10, "keep fewer reports")
        self.assertFalse(again["changed"])
        self.assertEqual(len(self.C.history(self.t, "adm.reports_keep")), 1)
        self.assertTrue(self.app.audit.search(tenant_id=self.t, action="adm.config.set"))

    def test_ADM002_sensitive_settings_need_an_admin_and_an_explicit_confirmation_and_hide_values(self):
        with self.assertRaises(Forbidden):
            self.C.set(self.u["registrar"], "sec.output_mode", "warn", "reduce blocking noise", confirm=True)
        with self.assertRaises(Conflict):
            self.C.set(self.u["admin"], "sec.output_mode", "warn", "reduce blocking noise")
        self.assertEqual(self.app.config.get("sec.output_mode", self.t), "redact")
        self.C.set(self.u["admin"], "sec.output_mode", "warn", "reduce blocking noise", confirm=True)
        self.assertEqual(self.app.config.get("sec.output_mode", self.t), "warn")
        self.assertEqual(self.C.history(self.t, "sec.output_mode")[0]["value_preview"], "(hidden: security-sensitive)")
        audit = [e for e in self.app.audit.search(tenant_id=self.t, action="adm.config.set") if e["target"] == "sec.output_mode"][0]
        self.assertEqual(audit["detail"]["new"], "(hidden)")
        with self.assertRaises(Forbidden):
            self.C.diff(self.t, "sec.output_mode", 1, 1)

    def test_ADM002_cross_setting_consistency_is_enforced_and_can_be_forced(self):
        self.C.set(self.u["admin"], "web.security_block_risk", 0.9, "stricter blocking in production")
        with self.assertRaises(Conflict) as cm:
            self.C.set(self.u["admin"], "web.security_redact_risk", 0.95, "redact only the worst content", confirm=True)
        self.assertIn("web.security_redact_risk (0.95) should be below web.security_block_risk (0.9)", cm.exception.detail["problems"][0])
        pv = self.C.preview(self.t, "web.security_redact_risk", 0.95)
        self.assertTrue(pv["conflicts_with_other_settings"])
        forced = self.C.set(self.u["admin"], "web.security_redact_risk", 0.95, "deliberate for a pilot", confirm=True, force_inconsistent=True)
        self.assertTrue(forced["warnings"])
        self.assertTrue(any(f["key"] == "web.security_redact_risk" for f in self.C.problems(self.t)["findings"]))

    def test_ADM002_batch_is_all_or_nothing_and_reports_every_error_at_once(self):
        with self.assertRaises(ValidationError) as cm:
            self.C.apply_batch(self.u["admin"], {"adm.reports_keep": 5, "adm.backup_rpo_hours": "x", "nope.key": 1}, "tidy up several settings")
        self.assertEqual(set(cm.exception.detail["errors"]), {"adm.backup_rpo_hours", "nope.key"})
        self.assertEqual(self.app.config.get("adm.reports_keep", self.t), 24)
        out = self.C.apply_batch(self.u["admin"], {"adm.reports_keep": 5, "adm.backup_rpo_hours": 26, "adm.log_burst_min": 8}, "tidy up several settings")
        self.assertEqual(sorted(a["key"] for a in out["applied"]), ["adm.log_burst_min", "adm.reports_keep"])
        self.assertEqual(out["unchanged"], ["adm.backup_rpo_hours"])
        with self.assertRaises(Conflict):
            self.C.apply_batch(self.u["admin"], {"sec.breach_notify_hours": 48}, "align with the data protection officer")
        with self.assertRaises(Forbidden):
            self.C.apply_batch(self.u["registrar"], {"sec.breach_notify_hours": 48}, "align with the data protection officer", confirm=True)
        with self.assertRaises(ValidationError):
            self.C.apply_batch(self.u["admin"], {}, "nothing to do really")
        with self.assertRaises(ValidationError):
            self.C.apply_batch(self.u["admin"], {f"custom.k{i}": i for i in range(51)}, "far too many settings")

    def test_ADM002_batch_consistency_considers_the_values_together(self):
        self.C.apply_batch(self.u["admin"], {"doc.chunk_chars": 500, "doc.chunk_overlap": 100}, "smaller chunks for short documents")
        with self.assertRaises(Conflict):
            self.C.apply_batch(self.u["admin"], {"doc.chunk_chars": 300, "doc.chunk_overlap": 400}, "bad combination")
        self.assertEqual(self.app.config.get("doc.chunk_overlap", self.t), 100)

    def test_ADM002_reset_and_rollback_restore_earlier_values_as_new_versions(self):
        for v in (30, 40, 50):
            self.C.set(self.u["admin"], "adm.backup_rpo_hours", v, f"set to {v} hours")
        rb = self.C.rollback(self.u["admin"], "adm.backup_rpo_hours", 1, "forty hours was too lax")
        self.assertEqual((rb["version"], self.app.config.get("adm.backup_rpo_hours", self.t)), (4, 30))
        self.assertEqual(self.C.history(self.t, "adm.backup_rpo_hours")[0]["reason"], "rollback to v1: forty hours was too lax")
        d = self.C.diff(self.t, "adm.backup_rpo_hours", 1, 3)
        self.assertEqual(d["changed"], {"value": [30, 50]})
        with self.assertRaises(NotFound):
            self.C.rollback(self.u["admin"], "adm.backup_rpo_hours", 99, "there is no such version")
        self.C.reset(self.u["admin"], "adm.backup_rpo_hours", "back to the standard")
        self.assertEqual(self.app.config.get("adm.backup_rpo_hours", self.t), 26)
        self.assertTrue(self.C.get(self.t, "adm.backup_rpo_hours")["is_default"])

    def test_ADM002_problems_finds_typos_invalid_stored_values_redundant_overrides_and_risky_choices(self):
        self.app.config.set("adm.backup_rpo_hour", 5, tenant_id=self.t, actor="x", reason="typo")
        self.app.config.set("adm.reports_keep", -4, tenant_id=self.t, actor="x", reason="written around validation")
        self.app.config.set("adm.log_burst_min", 5, tenant_id=self.t, actor="x", reason="same as default")
        self.app.config.set("sec.allow_unredacted_restricted", True, tenant_id=self.t, actor="x", reason="test")
        self.app.config.set("intg.sso_allow_admin", True, tenant_id=self.t, actor="x", reason="test")
        out = self.C.problems(self.t)
        by = {f["key"]: f for f in out["findings"]}
        self.assertIn("adm.backup_rpo_hours", by["adm.backup_rpo_hour"]["did_you_mean"])
        self.assertEqual(by["adm.reports_keep"]["severity"], "high")
        self.assertEqual(by["adm.log_burst_min"]["severity"], "info")
        self.assertEqual(by["sec.allow_unredacted_restricted"]["severity"], "high")
        self.assertEqual(by["intg.sso_allow_admin"]["severity"], "high")
        self.assertEqual(out["findings"][0]["severity"], "high")
        self.assertGreaterEqual(out["serious"], 3)

    def test_ADM002_custom_settings_are_allowed_but_unknown_ones_are_not_and_get_explains(self):
        self.C.set(self.u["admin"], "custom.pilot_flag", {"on": True}, "pilot switch for the exams office")
        self.assertEqual(self.C.get(self.t, "custom.pilot_flag")["value"], {"on": True})
        with self.assertRaises(NotFound) as cm:
            self.C.get(self.t, "adm.backup_rpo_hou")
        self.assertEqual(cm.exception.detail["did_you_mean"][0], "adm.backup_rpo_hours")
        self.assertEqual([c["key"] for c in self.C.recent_changes(self.t)], ["custom.pilot_flag"])

    def test_ADM002_over_http_with_roles_validation_and_confirmation(self):
        a, reg, staff = self.c["admin"], self.c["registrar"], self.c["staff"]
        self.assertEqual(staff.get("/adm/config/settings")["status"], 200)
        self.assertEqual(self.c["student"].get("/adm/config/settings")["status"], 403)
        self.assertEqual(reg.put("/adm/config/settings/adm.reports_keep", {"value": 9, "reason": "keep nine reports"})["status"], 403)
        bad = a.put("/adm/config/settings/adm.reports_keep", {"value": "nine", "reason": "keep nine reports"})
        self.assertEqual(bad["status"], 422)
        ok = self.ok(a.put("/adm/config/settings/adm.reports_keep", {"value": 9, "reason": "keep nine reports"}))
        self.assertTrue(ok["changed"])
        need = a.put("/adm/config/settings/sec.output_mode", {"value": "block", "reason": "block rather than redact"})
        self.assertEqual(need["status"], 409)
        self.assertEqual(self.ok(a.put("/adm/config/settings/sec.output_mode", {"value": "block", "reason": "block rather than redact", "confirm": True}))["changed"], True)
        self.assertEqual(self.ok(a.get("/adm/config/settings/adm.reports_keep"))["value"], 9)
        self.assertEqual(self.ok(staff.post("/adm/config/settings/preview", {"key": "adm.reports_keep", "value": 3}))["new"], 3)
        self.assertEqual(self.ok(a.put("/adm/config/settings/adm.backup_auto", {"value": False, "reason": "manual backups for now"}))["changed"], True)
        self.assertEqual(a.get("/adm/config/settings/nope.key")["status"], 404)
        self.assertEqual(self.ok(a.post("/adm/config/settings/batch", {"changes": {"adm.log_burst_min": 9}, "reason": "less sensitive bursts"}))["applied"][0]["key"], "adm.log_burst_min")
        a.put("/adm/config/settings/adm.reports_keep", {"value": 7, "reason": "keep seven reports"})
        self.assertEqual(self.ok(a.post("/adm/config/settings/adm.reports_keep/rollback", {"to_version": 1, "reason": "undo the change"}))["changed"], True)


if __name__ == "__main__":
    unittest.main()
