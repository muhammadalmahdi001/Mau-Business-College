"""SEC030 human oversight, wired into the operations the rules name: institutional decisions, record approval, agent actions that write, erasure, and grants of powerful permissions.
The five rules were added after the first release, so they are seeded switched off and each college turns on the ones it wants."""
import unittest

from silas.agt.tools import ToolContext
from silas.errors import Conflict, Forbidden
from tests.adm_base import AdmBase

BRIEF = {"options": [{"key": "a", "name": "A"}, {"key": "b", "name": "B"}], "criteria": [{"key": "cost", "weight": 1, "direction": "cost"}, {"key": "value", "weight": 2}],
         "scores": {"a": {"cost": 10, "value": 5}, "b": {"cost": 20, "value": 9}}}


class Wiring(AdmBase):
    def setUp(self):
        super().setUp()
        self.O = self.app.sec.oversight
        self.users2 = {"staff2": self.app.users.principal(self.app.users.upsert_external(self.t, "staff-2", role="staff", email="s2@mau.test", display_name="Staff Two")["id"])}

    def switch(self, key, on=True, role=None):
        r = self.O.rules(self.t, key)[0]
        self.O.set_rule(self.u["admin"], key, r["description"], r["match"], reviewer_role=role or r["reviewer_role"], sla_hours=r["sla_hours"], enabled=on)

    def test_SEC030_the_five_new_rules_are_seeded_off_and_the_older_one_stays_on(self):
        state = {r["key"]: r["enabled"] for r in self.O.rules(self.t)}
        self.assertEqual({k: v for k, v in state.items() if k != "bulk_notification"}, {"agent_write": False, "decision_record": False, "erasure_execute": False, "record_approval": False, "role_escalation": False})
        self.assertTrue(state["bulk_notification"])

    def test_SEC030_with_the_rules_off_nothing_changes(self):
        ins = self.app.ins
        d = ins.decisions.create(self.u["staff"], "Choose a vendor", "Which vendor do we choose?", BRIEF)
        ins.decisions.analyse(self.u["staff"], d["id"], seed=3)
        self.assertEqual(ins.decisions.decide(self.users2["staff2"], d["id"], "b", "Best value for the money available.")["status"], "decided")
        ins.store.put(self.u["staff"], "course", "BUS101", {"title": "Principles", "credits": 3}, submit=True)
        self.assertEqual(ins.store.approve(self.u["registrar"], "course", "BUS101", "ok")["status"], "approved")

    def test_SEC030_a_decision_waits_for_clearance_by_someone_other_than_the_requester_then_proceeds(self):
        self.switch("decision_record")
        ins = self.app.ins
        d = ins.decisions.create(self.u["staff"], "Choose a vendor", "Which vendor do we choose?", BRIEF)
        ins.decisions.analyse(self.u["staff"], d["id"], seed=3)
        with self.assertRaises(Conflict) as cm:
            ins.decisions.decide(self.users2["staff2"], d["id"], "b", "Best value for the money available.")
        item = cm.exception.detail["oversight_item"]
        self.assertEqual(cm.exception.detail["status"], "pending")
        self.assertEqual(ins.decisions.get(self.u["staff"], d["id"])["status"], "analysed")                     # nothing was recorded
        with self.assertRaises(Conflict):
            ins.decisions.decide(self.users2["staff2"], d["id"], "b", "Best value for the money available.")      # asking again does not clear it
        self.assertEqual(len([i for i in self.O.queue(self.u["registrar"]) if i["subject_id"] == d["id"]]), 1)    # and does not open a second item
        with self.assertRaises(Forbidden):
            self.O.decide(self.users2["staff2"], item, True)                                                    # the requester cannot clear their own request
        with self.assertRaises(Forbidden):
            self.O.decide(self.u["staff"], item, True)                                                          # staff are below the reviewer role
        self.O.decide(self.u["registrar"], item, True, "reviewed")
        self.assertEqual(ins.decisions.decide(self.users2["staff2"], d["id"], "b", "Best value for the money available.")["status"], "decided")

    def test_SEC030_a_rejected_request_stays_blocked(self):
        self.switch("decision_record")
        ins = self.app.ins
        d = ins.decisions.create(self.u["staff"], "Choose a vendor", "Which vendor do we choose?", BRIEF)
        ins.decisions.analyse(self.u["staff"], d["id"], seed=3)
        with self.assertRaises(Conflict) as cm:
            ins.decisions.decide(self.users2["staff2"], d["id"], "b", "Best value for the money available.")
        self.O.decide(self.u["registrar"], cm.exception.detail["oversight_item"], False, "the analysis is incomplete")
        again = self.O.require(self.users2["staff2"], "ins", "decision.decide", "decision", d["id"])
        self.assertFalse(again["cleared"])

    def test_SEC030_record_approval_is_gated_per_version(self):
        self.switch("record_approval")
        s = self.app.ins.store
        s.put(self.u["staff"], "course", "BUS101", {"title": "Principles", "credits": 3}, submit=True)
        with self.assertRaises(Conflict) as cm:
            s.approve(self.u["registrar"], "course", "BUS101", "ok")
        self.assertEqual(s.live(self.t, "course"), [])
        self.O.decide(self.u["admin"], cm.exception.detail["oversight_item"], True)
        self.assertEqual(s.approve(self.u["registrar"], "course", "BUS101", "ok")["status"], "approved")
        s.put(self.u["staff"], "course", "BUS101", {"title": "Principles v2", "credits": 3}, submit=True)
        with self.assertRaises(Conflict):
            s.approve(self.u["registrar"], "course", "BUS101", "second version needs its own clearance")

    def test_SEC030_an_agent_action_that_writes_is_held_for_clearance_and_reads_are_not(self):
        from silas.agt.tools import Tool
        sys_ = self.app.agt
        saved = []
        sys_.tools.register_extension(Tool("ana.save_note", "Save a note", {"type": "object", "properties": {"text": {"type": "string"}}}, lambda c, a: saved.append(a["text"]) or {"saved": a["text"]}, side_effect="write"))
        ctx = lambda: ToolContext(self.app, self.u["staff"], sys_, None, None)
        self.assertTrue(sys_.invoker.invoke(ctx(), "ana.save_note", {"text": "one"}).ok)                          # rule off: runs
        self.switch("agent_write")
        held = sys_.invoker.invoke(ctx(), "ana.save_note", {"text": "two"})
        self.assertFalse(held.ok)
        self.assertEqual((held.error_code, held.needs_approval), ("oversight_required", True))
        self.assertEqual(saved, ["one"])                                                                          # the handler never ran
        self.assertTrue(sys_.invoker.invoke(ctx(), "calc.evaluate", {"expression": "2+2"}).ok)                    # no side effect: never held
        self.O.decide(self.u["registrar"], held.detail["oversight_item"], True)
        self.assertTrue(sys_.invoker.invoke(ctx(), "ana.save_note", {"text": "two"}).ok)
        self.assertEqual(saved, ["one", "two"])
        self.assertFalse(sys_.invoker.invoke(ctx(), "ana.save_note", {"text": "different arguments"}).ok)         # clearance covers exactly these arguments

    def test_SEC030_erasure_needs_clearance_before_it_is_carried_out(self):
        self.switch("erasure_execute", role="admin")
        self.app.sec.consent.grant(self.u["student"], "ai_assistant_use")
        req = self.app.sec.deletions.request(self.u["student"], reason="leaving the college")
        self.app.sec.deletions.decide(self.u["registrar"], req["id"], True)
        with self.assertRaises(Conflict) as cm:
            self.app.sec.deletions.execute(self.u["registrar"], req["id"])
        self.assertEqual(self.app.sec.deletions.get(self.u["registrar"], req["id"])["status"], "approved")           # not executed yet
        with self.assertRaises(Forbidden):
            self.O.decide(self.u["registrar"], cm.exception.detail["oversight_item"], True)                       # needs an administrator
        self.O.decide(self.u["admin"], cm.exception.detail["oversight_item"], True)
        self.assertEqual(self.app.sec.deletions.execute(self.u["registrar"], req["id"])["status"], "executed")

    def test_SEC030_granting_powerful_permissions_needs_clearance_but_ordinary_grants_do_not(self):
        self.switch("role_escalation")
        rb = self.app.sec.rbac
        rb.assign(self.u["admin"], self.u["staff"].user_id, grants=["chat.use"], reason="ordinary grant needs no review")
        with self.assertRaises(Conflict) as cm:
            rb.assign(self.u["admin"], self.u["staff"].user_id, grants=["adm.admin"], reason="needs the administration area")
        self.assertFalse(self.u["staff"].can("adm.admin"))
        self.O.decide(self.u["admin2"], cm.exception.detail["oversight_item"], True)
        self.assertTrue(rb.assign(self.u["admin"], self.u["staff"].user_id, grants=["adm.admin"], reason="needs the administration area"))
        self.assertEqual(self.O.risky_permissions(["chat.use", "sec.audit.read", "adm.admin", "ops.admin"]), ["adm.admin", "ops.admin", "sec.audit.read"])

    def test_SEC030_the_existing_bulk_notification_gate_still_works(self):
        self.assertTrue(self.O.rules(self.t, "bulk_notification")[0]["enabled"])
        res = self.O.require(self.u["staff"], "intg", "notify.bulk", "notification", "bulk:x", {"recipients": 500})
        self.assertTrue(res["needed"])

    def test_SEC030_the_gate_helper_names_the_item_and_what_to_do(self):
        self.switch("decision_record")
        with self.assertRaises(Conflict) as cm:
            self.O.gate(self.u["staff"], "ins", "decision.decide", "decision", "dx", what="recording this decision")
        self.assertIn("recording this decision", cm.exception.message)
        self.assertIn("/sec/oversight", cm.exception.detail["hint"])
        self.assertEqual(self.O.gate(self.u["staff"], "ins", "nothing", "x", "y")["needed"], False)


if __name__ == "__main__":
    unittest.main()
