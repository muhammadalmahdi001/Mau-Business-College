"""INS001 tooling: CSV importer, go-live readiness audit and the personal digest."""
import unittest

from silas.errors import Forbidden, ValidationError
from silas.ins.importer import canon, parse_csv, split_list, to_bool
from tests.ins_base import InsBase

UNITS = "Unit Code,Unit Title,Credits,Prerequisites,Offered Terms\nBUS101,Principles of Management,3,,1;3\nBUS201,Organisational Behaviour,3,BUS101,2\nbad row,,x,,\nBUS301,Strategic Management,4,BUS201,3\n"


class Importer(InsBase):
    def setUp(self):
        super().setUp()
        self.im = self.ins.importer

    def test_INS001_csv_parsing_handles_bom_delimiters_and_duplicates(self):
        h, rows = parse_csv("\ufeffCode;Title\nA1;One\nB2;Two\n")
        self.assertEqual((h, len(rows), rows[0]["title"], rows[0]["__row__"]), (["code", "title"], 2, "One", 2))
        for bad in ("", "Code,Title\n", "Code,Code\nA,B\n"):
            with self.assertRaises(ValidationError):
                parse_csv(bad)
        self.assertEqual(split_list("a; b|c ;"), ["a", "b", "c"])
        self.assertEqual((to_bool("Yes"), to_bool("0")), (True, False))
        self.assertEqual(canon(" Unit Code "), "unit_code")

    def test_INS001_plan_reports_create_update_unchanged_and_row_errors_before_writing(self):
        self.put("course", "BUS101", {"title": "Principles of Management", "credits": 3, "offered_terms": [1, 3]})
        plan = self.im.plan(self.p["staff"], "course", UNITS)
        by = {r["key"]: r for r in plan["results"] if r["key"]}
        self.assertEqual(by["BUS101"]["action"], "unchanged")
        self.assertEqual(by["BUS201"]["action"], "create")
        self.assertEqual(plan["counts"], {"create": 2, "update": 0, "unchanged": 1, "error": 1})
        err = next(r for r in plan["results"] if r["action"] == "error")
        self.assertEqual(err["row"], 4)
        self.assertEqual(self.ins.store.list(self.p["staff"], "course")["total"], 1)
        changed = self.im.plan(self.p["staff"], "course", UNITS.replace("BUS101,Principles of Management,3", "BUS101,Principles of Management,4"))
        self.assertEqual(next(r for r in changed["results"] if r["key"] == "BUS101")["changed_fields"], ["credits"])

    def test_INS001_apply_writes_drafts_never_live_records_and_blocks_on_errors(self):
        blocked = self.im.apply(self.p["staff"], "course", UNITS)
        self.assertFalse(blocked["applied"])
        done = self.im.apply(self.p["staff"], "course", UNITS, skip_errors=True)
        self.assertEqual((len(done["written"]), done["errors_skipped"]), (3, 1))
        self.assertEqual(self.ins.store.live(self.t, "course"), [])
        self.assertEqual({r["status"] for r in done["written"]}, {"draft"})
        sub = self.im.apply(self.p["staff"], "course", UNITS.replace("BUS301", "BUS302"), skip_errors=True, submit=True)
        self.assertTrue(all(w["status"] == "pending" for w in sub["written"]))
        self.assertEqual(len(self.ins.store.pending(self.p["registrar"])), 3)

    def test_INS001_every_kind_has_a_template_that_imports_cleanly(self):
        for kind in self.im.kinds():
            if kind in ("service", "office"):
                continue
            t = self.im.template(kind)
            plan = self.im.plan(self.p["staff"], kind, t["csv"])
            self.assertEqual(plan["counts"]["error"], 0, (kind, plan["results"]))
        for kind in ("service", "office"):
            self.assertEqual(self.im.plan(self.p["staff"], kind, self.im.template(kind)["csv"])["counts"]["error"], 0, kind)

    def test_INS001_programme_units_hours_and_money_cells_are_understood(self):
        csv_ = "code,name,level,duration_months,mode,intakes,units\nDBM,Diploma in Business Management,diploma,24,full-time;evening,January;September,BUS101:1;BUS201:2:elective\n"
        self.im.apply(self.p["staff"], "programme", csv_)
        rec = self.ins.store.get(self.p["staff"], "programme", "DBM", live=False)
        self.assertEqual(rec["data"]["units"], [{"code": "BUS101", "term": 1, "core": True}, {"code": "BUS201", "term": 2, "core": False}])
        self.assertEqual(rec["data"]["intakes"], [1, 9])
        fee = self.im.plan(self.p["staff"], "fee_item", "name,category,amount,per,programme\nTuition DBM,tuition,\"45,000\",term,DBM\n")
        self.assertEqual(fee["counts"]["create"], 1)
        office = self.im.apply(self.p["staff"], "office", "name,hours,phone\nRegistrar,mon-fri=08:00-17:00;sat=09:00-12:00,+254700000001\n")
        self.assertTrue(office["applied"])

    def test_INS001_header_mapping_overrides_and_unknown_columns_are_reported(self):
        plan = self.im.plan(self.p["staff"], "course", "ref,name_of_unit,cr,colour\nBUS101,Principles,3,red\n", mapping={"ref": "code", "name_of_unit": "title", "cr": "credits"})
        self.assertEqual(plan["counts"]["create"], 1)
        self.assertEqual(plan["columns_not_recognised"], ["colour"])

    def test_INS001_import_needs_write_permission_and_a_supported_kind(self):
        with self.assertRaises(Forbidden):
            self.im.plan(self.p["student"], "course", UNITS)
        with self.assertRaises(ValidationError):
            self.im.plan(self.p["staff"], "process", UNITS)

    def test_INS001_http_import_flow(self):
        st = self.c["staff"]
        self.assertIn("course", st.get("/ins/import/kinds")["json"]["data"]["kinds"])
        self.assertIn("code,title", st.get("/ins/import/template/course")["json"]["data"]["csv"])
        plan = st.post("/ins/import/course/plan", {"csv": UNITS})
        self.assertEqual(plan["json"]["data"]["counts"]["error"], 1)
        applied = st.post("/ins/import/course/apply", {"csv": UNITS, "skip_errors": True})
        self.assertEqual(len(applied["json"]["data"]["written"]), 3)
        self.assertEqual(self.c["student"].post("/ins/import/course/plan", {"csv": UNITS})["status"], 403)


class Readiness(InsBase):
    def test_INS001_an_empty_installation_is_not_ready_and_blockers_name_the_fix(self):
        r = self.ins.readiness.run(self.p["staff"])
        self.assertFalse(r["ready_for_launch"])
        msgs = " | ".join(b["message"] for b in r["blockers"])
        self.assertIn("No emergency contacts", msgs)
        self.assertIn("calendar is empty", msgs)
        self.assertTrue(all(b["fix"] for b in r["blockers"]))
        self.assertLess(r["score"], 40)

    def test_INS001_a_seeded_college_passes_the_blockers_that_data_can_fix(self):
        self.seed_calendar(); self.seed_academic(); self.seed_services()
        self.seed_policy_doc()
        self.app.config.set("ins.emergency_contacts", [{"name": "Counsellor", "phone": "+254700123456"}], tenant_id=self.t, actor="test")
        r = self.ins.readiness.run(self.p["staff"])
        self.assertEqual([b["message"] for b in r["blockers"]], [])
        self.assertTrue(r["ready_for_launch"])
        self.assertGreater(r["score"], 55)
        self.assertIn("INS011", r["by_feature"])

    def test_INS001_cross_reference_errors_are_found(self):
        self.seed_calendar(); self.seed_academic()
        self.put("fee_item", "GHOST", {"name": "Tuition ghost", "category": "tuition", "amount": 1, "programme_codes": ["NOPE"]})
        self.put("exam_slot", "X", {"course_code": "ZZZ999", "date": self.d(5), "start_time": "09:00", "end_time": "10:00"})
        self.put("assessment_scheme", "odd", {"components": [{"name": "Exam", "kind": "exam", "weight": 100}], "grade_scale": "missing"})
        r = self.ins.readiness.run(self.p["staff"])
        text = " | ".join(c["message"] for c in r["blockers"] + r["warnings"])
        self.assertIn("fee item(s) refer to unknown programmes", text)
        self.assertIn("timetable slot(s) refer to unknown units", text)
        self.assertIn("grading scale that does not exist", text)

    def test_INS001_pending_backlog_and_self_approval_are_flagged(self):
        self.app.config.set("ins.allow_self_approval", True, tenant_id=self.t, actor="test")
        self.ins.store.put(self.p["staff"], "course", "BUS101", {"title": "x", "credits": 3}, submit=True)
        self.app.db.execute("UPDATE ins_record_versions SET submitted_at=?", [self.today - 10 * 86400])
        r = self.ins.readiness.run(self.p["staff"])
        text = " | ".join(c["message"] for c in r["warnings"])
        self.assertIn("Self-approval is enabled", text)
        self.assertIn("waited over a week", text)

    def test_INS001_readiness_is_for_staff_and_available_over_http(self):
        with self.assertRaises(Forbidden):
            self.ins.readiness.run(self.p["student"])
        self.assertEqual(self.c["staff"].get("/ins/readiness")["status"], 200)
        self.assertEqual(self.c["student"].get("/ins/readiness")["status"], 403)


class Digest(InsBase):
    def setUp(self):
        super().setUp()
        self.seed_calendar(); self.seed_academic(); self.seed_services()

    def test_INS001_digest_collects_deadlines_announcements_requests_and_tasks(self):
        s = self.p["student"]
        self.ins.registration.set_profile(s, {"programme": "DBM"})
        a = self.ins.announcements.create(self.p["staff"], "Fee notice", "NOTICE TO ALL STUDENTS. Fees must be paid at the Finance Office by 5 June 2026.")
        self.ins.announcements.approve(self.p["registrar"], a["id"])
        r = self.ins.desk.create(s, "ict", "Wifi", "wifi is down in the library")
        self.ins.desk.comment(self.p["staff"], r["id"], "We are looking into it")
        d = self.ins.digest.build(s)
        self.assertEqual(d["term"]["week"], 5)
        self.assertEqual(d["deadlines"][0]["title"], "Fee payment deadline")
        self.assertEqual(len(d["announcements_unread"]), 1)
        self.assertEqual(d["requests"][0]["latest_reply"], "We are looking into it")
        self.assertGreaterEqual(d["needs_attention"], 2)
        self.assertNotIn("desk", d)
        self.assertIsNone(d["profile_hint"])

    def test_INS001_staff_digest_adds_desk_and_approvals_and_students_see_neither(self):
        self.ins.store.put(self.p["staff"], "course", "BUS999", {"title": "x", "credits": 1}, submit=True)
        self.ins.desk.create(self.p["student"], "ict", "Wifi", "wifi is down in the library")
        self.app.db.execute("UPDATE ins_requests SET sla_due_at=?", [self.today - 100])
        reg = self.ins.digest.build(self.p["registrar"])
        self.assertEqual((reg["approvals_waiting"], reg["desk"]["overdue"]), (1, 1))
        stu = self.ins.digest.build(self.p["student"])
        self.assertNotIn("approvals_waiting", stu)
        self.assertIn("Save your programme", stu["profile_hint"])
        r = self.c["student"].get("/ins/digest")
        self.assertEqual(r["status"], 200)


if __name__ == "__main__":
    unittest.main()
