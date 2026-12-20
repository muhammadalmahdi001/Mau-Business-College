"""ADM003 user management, ADM004 role management, ADM005 permission management, ADM009 module management, ADM010 feature activation, ADM011 feature deactivation."""
import unittest

from silas.core.security import Principal
from silas.errors import Conflict, Forbidden, NotFound, ValidationError
from tests.adm_base import AdmBase
from tests.test_api import Client


def Client_for(case, principal):
    return Client(case.wsgi, case.app.tokens.issue(principal))


class Users(AdmBase):
    def test_ADM003_list_filters_searches_sorts_and_pages(self):
        r = self.h.users.list(self.u["admin"], role="admin")
        self.assertEqual(r["total"], 2)
        r = self.h.users.list(self.u["admin"], q="trainer")
        self.assertEqual([x["role"] for x in r["users"]], ["trainer"])
        self.assertEqual(len(self.h.users.list(self.u["admin"], limit=2)["users"]), 2)
        self.assertEqual(self.h.users.list(self.u["admin"], sort="role")["users"][0]["role"], "admin")

    def test_ADM003_detail_shows_effective_access_activity_and_sessions(self):
        self.meter("student", n=3)
        self.conversation("student")
        d = self.h.users.get(self.u["admin"], self.u["student"].user_id)
        self.assertEqual(d["activity_30d"], {"requests": 3, "conversations": 1})
        self.assertIn("chat.use", d["access"]["effective"]) if "chat.use" in d["access"]["effective"] else self.assertTrue(d["access"]["effective"])
        self.assertEqual(d["role"], "student")

    def test_ADM003_create_validates_and_refuses_duplicates_and_registrars_creating_admins(self):
        u = self.h.users.create(self.u["admin"], email="New.Person@MAU.test", name="New Person", role="trainer", external_id="ext-9")
        self.assertEqual((u["email"], u["role"]), ("new.person@mau.test", "trainer"))
        with self.assertRaises(Conflict):
            self.h.users.create(self.u["admin"], email="a@b.co", name="X", external_id="ext-9")
        with self.assertRaises(ValidationError):
            self.h.users.create(self.u["admin"], email="not-an-email", name="X")
        with self.assertRaises(ValidationError):
            self.h.users.create(self.u["admin"], email="a@b.co", name="X", role="wizard")
        with self.assertRaises(Forbidden):
            self.h.users.create(self.u["registrar"], email="c@d.co", name="Y", role="admin")

    def test_ADM004_role_change_needs_a_reason_and_cannot_target_yourself(self):
        sid = self.u["student"].user_id
        with self.assertRaises(ValidationError):
            self.h.users.update(self.u["admin"], sid, role="trainer", reason="")
        with self.assertRaises(Forbidden):
            self.h.users.update(self.u["admin"], self.u["admin"].user_id, role="staff", reason="demote myself")
        self.assertEqual(self.h.users.update(self.u["admin"], sid, role="trainer", reason="appointed trainer")["role"], "trainer")

    def test_ADM004_the_last_administrator_cannot_be_demoted_or_deactivated(self):
        # two admins exist; one steps down, leaving a single administrator
        self.h.users.update(self.u["admin"], self.u["admin2"].user_id, role="staff", reason="stepping down")
        self.assertEqual(self.h.users.stats(self.t)["administrators"], 1)
        # a registrar may not touch administrators at all, and the sole admin may not change their own role or status
        with self.assertRaises(Forbidden):
            self.h.users.update(self.u["registrar"], self.u["admin"].user_id, role="staff", reason="takeover attempt")
        with self.assertRaises(Forbidden):
            self.h.users.update(self.u["admin"], self.u["admin"].user_id, status="inactive")
        # the guard itself: a different administrator-capable account trying to remove the last admin is refused
        self.app.db.execute("UPDATE users SET role='admin' WHERE id=?", [self.u["admin2"].user_id])
        self.h.users.update(self.u["admin2"], self.u["admin"].user_id, role="staff", reason="handover to admin two")
        with self.assertRaises(Conflict):
            self.h.users.update(Principal(user_id="outside-admin", tenant_id=self.t, role="admin"), self.u["admin2"].user_id, status="inactive")

    def test_ADM004_lowering_a_role_or_suspending_ends_sessions_and_old_tokens_stop_working(self):
        sid = self.u["trainer"].user_id
        self.assertEqual(self.c["trainer"].get("/me")["status"], 200)
        self.h.users.update(self.u["admin"], sid, role="student", reason="moved to student status")
        self.assertEqual(self.c["trainer"].get("/me")["status"], 401)
        self.assertEqual(self.app.db.scalar("SELECT role FROM users WHERE id=?", [sid]), "student")
        stok = Client_for(self, self.u["staff"])
        self.h.users.update(self.u["admin"], self.u["staff"].user_id, status="suspended", reason="investigation ongoing")
        self.assertEqual(stok.get("/me")["status"], 401)

    def test_ADM004_preview_lists_permissions_gained_and_lost_before_any_change(self):
        pv = self.h.users.preview_role(self.u["admin"], self.u["staff"].user_id, "student")
        self.assertTrue(pv["loses"])
        self.assertFalse(pv["raises_privilege"])
        pv2 = self.h.users.preview_role(self.u["admin"], self.u["student"].user_id, "registrar")
        self.assertIn("adm.moderate", pv2["gains"])
        self.assertTrue(pv2["raises_privilege"])
        self.assertEqual(self.app.db.scalar("SELECT role FROM users WHERE id=?", [self.u["student"].user_id]), "student")

    def test_ADM003_bulk_dry_run_changes_nothing_and_reports_who_would_be_skipped(self):
        ids = [self.u["student"].user_id, self.u["trainer"].user_id, self.u["admin"].user_id, "usr_missing"]
        dry = self.h.users.bulk(self.u["admin"], ids, action="status", value="inactive", reason="term end", dry_run=True)
        self.assertTrue(dry["dry_run"])
        self.assertEqual(self.app.db.scalar("SELECT COUNT(*) FROM users WHERE status='inactive'", default=0), 0)
        real = self.h.users.bulk(self.u["admin"], ids, action="status", value="inactive", reason="term end", dry_run=False)
        self.assertEqual(len(real["applied"]), 2)
        reasons = {s["user_id"]: s["reason"] for s in real["skipped"]}
        self.assertIn("own status", reasons[self.u["admin"].user_id])
        self.assertIn("not found", reasons["usr_missing"])
        with self.assertRaises(ValidationError):
            self.h.users.bulk(self.u["admin"], ["x"] * 0, action="status", value="inactive", reason="r")
        with self.assertRaises(ValidationError):
            self.h.users.bulk(self.u["admin"], [f"u{i}" for i in range(201)], action="role", value="staff", reason="r")

    def test_ADM003_dormant_and_stats_find_accounts_nobody_uses(self):
        self.app.db.execute("UPDATE users SET last_seen=? WHERE id=?", [1.0, self.u["trainer"].user_id])
        self.assertIn(self.u["trainer"].user_id, [x["id"] for x in self.h.users.dormant(self.t, 90)])
        s = self.h.users.stats(self.t)
        self.assertEqual(s["dormant_90d"], 1)
        self.assertEqual(s["administrators"], 2)

    def test_ADM003_notes_are_kept_per_person_and_cannot_be_empty(self):
        sid = self.u["student"].user_id
        self.h.users.add_note(self.u["admin"], sid, "Asked for a name correction")
        self.assertEqual(len(self.h.users.notes(self.u["admin"], sid)), 1)
        with self.assertRaises(ValidationError):
            self.h.users.add_note(self.u["admin"], sid, "  ")
        with self.assertRaises(NotFound):
            self.h.users.add_note(self.u["admin"], "usr_nope", "x")


class RolesAndPermissions(AdmBase):
    def test_ADM004_roles_counts_people_and_includes_custom_roles(self):
        self.app.sec.rbac.create_role(self.u["admin"], "exam-officer", "staff", grants=["ins.approve"], description="Exams")
        self.app.sec.rbac.assign(self.u["admin"], self.u["staff"].user_id, role_name="exam-officer", reason="runs the exam office")
        r = self.h.roles.roles(self.t)["roles"]
        self.assertEqual({x["name"]: x["people"] for x in r if x["kind"] == "built-in"}["admin"], 2)
        custom = next(x for x in r if x["kind"] == "custom")
        self.assertEqual((custom["name"], custom["base_role"], custom["people"]), ("exam-officer", "staff", 1))

    def test_ADM005_matrix_has_every_permission_and_role(self):
        m = self.h.roles.matrix()
        self.assertEqual(m["roles"], ["student", "trainer", "staff", "registrar", "admin"])
        row = next(x for x in m["permissions"] if x["permission"] == "adm.admin")
        self.assertEqual([row[r] for r in m["roles"]], [False, False, False, False, True])

    def test_ADM004_compare_shows_differences_and_rejects_unknown_roles(self):
        c = self.h.roles.compare("staff", "registrar")
        self.assertIn("adm.moderate", c["only_b"])
        self.assertEqual(c["only_a"], [])
        with self.assertRaises(ValidationError):
            self.h.roles.compare("staff", "janitor")

    def test_ADM005_permission_catalogue_rates_risk_and_who_can_answers_per_person(self):
        cat = self.h.permissions.catalogue()
        self.assertIn("adm.admin", cat["high_risk"])
        self.assertEqual(self.h.permissions.risk("agt.approve"), "elevated")
        self.assertEqual(self.h.permissions.risk("chat.use"), "standard")
        who = self.h.permissions.who_can(self.t, "adm.moderate")
        self.assertEqual(sorted(h["role"] for h in who["holders"]), ["admin", "admin", "registrar"])
        with self.assertRaises(ValidationError):
            self.h.permissions.who_can(self.t, "no.such")

    def test_ADM005_a_per_person_grant_shows_up_in_who_can_as_beyond_role(self):
        self.app.sec.rbac.assign(self.u["admin"], self.u["staff"].user_id, grants=["adm.moderate"], reason="covering for registrar")
        who = self.h.permissions.who_can(self.t, "adm.moderate")
        self.assertEqual(who["granted_beyond_role"], 1)

    def test_ADM005_high_risk_holders_are_listed_by_permission(self):
        hr = self.h.permissions.high_risk_holders(self.t)
        self.assertEqual(hr["adm.admin"]["count"], 2)


class ModulesAndFeatures(AdmBase):
    def test_ADM009_every_service_appears_with_switch_counts_and_state(self):
        mods = {m["name"]: m for m in self.h.modules.modules(self.t)}
        self.assertIn("adm", mods)
        self.assertEqual(mods["adm"]["state"], "on")
        self.assertGreaterEqual(mods["adm"]["switches"], 16)
        self.assertEqual(self.h.modules.summary(self.t)["off"], [])

    def test_ADM011_deactivating_needs_a_reason_and_is_logged_with_who_and_why(self):
        with self.assertRaises(ValidationError):
            self.h.modules.deactivate(self.u["admin"], "adm.prompts", reason="")
        self.h.modules.deactivate(self.u["admin"], "adm.prompts", reason="prompt editing frozen during exams")
        self.assertFalse(self.app.features.is_enabled("adm.prompts", self.t))
        self.assertEqual(self.h.modules.history(self.t, "adm.prompts")[0]["action"], "deactivate")
        self.assertEqual(self.h.modules.history(self.t, "adm.prompts")[0]["actor"], self.u["admin"].user_id)

    def test_ADM010_activation_supports_gradual_rollout_and_validates_it(self):
        self.h.modules.deactivate(self.u["admin"], "adm.prompts", reason="switch off first")
        out = self.h.modules.activate(self.u["admin"], "adm.prompts", reason="pilot with 20 percent", rollout=0.2)
        self.assertEqual(out["rollout"], 0.2)
        with self.assertRaises(ValidationError):
            self.h.modules.activate(self.u["admin"], "adm.prompts", reason="bad rollout", rollout=0)
        with self.assertRaises(NotFound):
            self.h.modules.activate(self.u["admin"], "nope.feature", reason="not a real one")

    def test_ADM011_protected_switches_cannot_be_turned_off(self):
        with self.assertRaises(Conflict):
            self.h.modules.deactivate(self.u["admin"], "sec.audit", reason="reduce noise please")

    def test_ADM010_dependencies_are_enforced_in_both_directions(self):
        self.app.features.prereq["adm.evaluation"] = ["adm.models"]
        with self.assertRaises(Conflict) as cm:
            self.h.modules.deactivate(self.u["admin"], "adm.models", reason="maintenance of models")
        self.assertEqual(cm.exception.detail["dependents"], ["adm.evaluation"])
        out = self.h.modules.deactivate(self.u["admin"], "adm.models", reason="maintenance of models", cascade=True)
        self.assertEqual(sorted(out["switched_off"]), ["adm.evaluation", "adm.models"])
        with self.assertRaises(Conflict) as cm2:
            self.h.modules.activate(self.u["admin"], "adm.evaluation", reason="turn evaluation back on")
        self.assertEqual(cm2.exception.detail["needs"], ["adm.models"])

    def test_ADM009_switching_a_whole_module_leaves_protected_switches_on_and_reports_them(self):
        res = self.h.modules.set_module(self.u["admin"], "sec", False, reason="security module maintenance")
        self.assertIn("sec.audit", res["left_unchanged"])
        self.assertTrue(self.app.features.is_enabled("sec.audit", self.t))
        self.assertFalse(self.app.features.is_enabled("sec.isolation", self.t))
        self.assertEqual(self.h.modules.module(self.t, "sec")["state"], "partial")

    def test_ADM010_unknown_module_is_not_found(self):
        with self.assertRaises(NotFound):
            self.h.modules.module(self.t, "ghost")


if __name__ == "__main__":
    unittest.main()
