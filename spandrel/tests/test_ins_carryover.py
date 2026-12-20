"""Batch 6 carry-overs: session entity memory, escalation, flood control, starter pack, global search, safe CSV export, and the portal record answer inside the assistant."""
import time

from silas.errors import RateLimited
from tests.intg_base import IntgBase
from tests.sec_base import SecBase


def prepare(case):
    adm = case.users["admin"]
    store = case.app.ins.store
    store.put(case.users["staff"], "programme", "dbm", {"name": "Diploma in Business Management", "level": "diploma", "duration_months": 24, "mode": ["full-time"],
                                                       "units": [{"code": "BM101", "term": 1, "core": True}]}, title="Diploma in Business Management", submit=True)
    store.approve(adm, "programme", "dbm")
    store.put(case.users["staff"], "course", "BM101", {"title": "Principles of Management", "credits": 3}, title="Principles of Management", submit=True)
    store.approve(adm, "course", "BM101")
    store.put(case.users["staff"], "office", "fin", {"name": "Finance Office", "responsibilities": ["Fees and payments"], "location": "Block A"}, title="Finance Office", submit=True)
    store.approve(adm, "office", "fin")


class Carryover(SecBase):
    def setUp(self):
        super().setUp()
        prepare(self)

    def ask(self, who, q, **kw):
        return self.ok(self.c[who].post("/ins/ask", {"question": q, **kw}))

    def test_INS001_follow_up_inherits_programme_from_the_same_session_and_not_from_another(self):
        first = self.ask("student", "How long is the Diploma in Business Management?", session_id="s1")
        self.assertIn("2 years", first["answer"])
        follow = self.ask("student", "and how many units does it have?", session_id="s1")
        self.assertTrue(any("programmes" in c for c in follow.get("carried_over", [])), follow)
        other = self.ask("student2", "and how many units does it have?", session_id="s1")
        self.assertNotIn("carried_over", other)
        fresh = self.ask("student", "and how many units does it have?", session_id="s-new")
        self.assertNotIn("carried_over", fresh)
        self.assertTrue(self.ok(self.c["student"].delete("/ins/sessions/s1"))["cleared"])
        self.assertNotIn("carried_over", self.ask("student", "and how many units does it have?", session_id="s1"))

    def test_INS012_unsatisfactory_answer_is_escalated_once_by_its_owner_with_context(self):
        q = self.ask("student", "Where do I collect the weird special permit form?")
        r = self.ok(self.c["student"].post(f"/ins/questions/{q['question_id']}/escalate", {"note": "I need it today"}))
        req = self.app.db.one("SELECT subject, body FROM ins_requests WHERE id=?", [r["request"]["id"]])
        self.assertIn("weird special permit", req["body"])
        self.assertIn("I need it today", req["body"])
        self.assertEqual(self.c["student"].post(f"/ins/questions/{q['question_id']}/escalate", {})["status"], 409)
        self.assertEqual(self.c["student2"].post(f"/ins/questions/{q['question_id']}/escalate", {})["status"], 404)
        self.assertEqual(self.ok(self.c["staff"].get("/ins/escalations/stats"))["total"], 1)

    def test_INS020_flood_control_limits_duplicates_and_pauses_repeat_offenders(self):
        self.app.config.set("ins.flood_per_minute", 5, tenant_id=self.t)
        self.app.config.set("ins.flood_duplicates", True, tenant_id=self.t)
        a = self.ask("student", "What is the fee structure?")
        dup = self.ask("student", "what is the fee structure")
        self.assertEqual((dup["status"], dup["question_id"]), ("duplicate", a["question_id"]))
        for i in range(3):
            self.ask("student", f"Question number {i} about hostels")
        r = self.c["student"].post("/ins/ask", {"question": "one more question about exams"})
        self.assertEqual(r["status"], 429)
        self.assertGreaterEqual(r["json"]["error"]["detail"]["retry_after"], 60)
        self.assertEqual(self.c["student"].post("/ins/ask", {"question": "still more"})["status"], 429)
        self.assertEqual(self.ask("staff", "What is the fee structure?")["domain"] is not None, True)
        blocked = self.ok(self.c["admin"].get("/ins/flood/blocked"))["blocked"]
        self.assertEqual(len(blocked), 1)
        self.ok(self.c["admin"].delete(f"/ins/flood/blocked/{self.users['student'].user_id}"))
        self.assertEqual(self.c["student"].post("/ins/ask", {"question": "back again after unblock"})["status"], 200)

    def test_INS001_starter_pack_creates_unsubmitted_drafts_only_and_is_idempotent(self):
        cat = self.ok(self.c["admin"].get("/ins/starter"))
        self.assertTrue(any(i["id"] == "grading-scale" for i in cat["items"]))
        res = self.ok(self.c["admin"].post("/ins/starter/seed", {}))
        self.assertGreaterEqual(len(res["created_as_drafts"]), 10)
        self.assertEqual(res["failed"], [])
        self.assertIsNone(self.app.ins.store.live_one(self.t, "glossary", "cdacc"))
        self.assertEqual(self.app.db.one("SELECT v.status FROM ins_record_versions v JOIN ins_records r ON r.id=v.record_id WHERE r.rkey='cdacc'")["status"], "draft")
        self.assertEqual(self.ok(self.c["admin"].post("/ins/starter/seed", {}))["created_as_drafts"], [])
        self.assertEqual(self.c["registrar"].post("/ins/starter/seed", {})["status"], 403)

    def test_INS003_global_search_spans_records_faq_and_own_requests_only(self):
        self.app.ins.desk.create(self.users["student"], "student_support", "Management textbook missing", "I cannot find the textbook")
        self.app.ins.desk.create(self.users["student2"], "student_support", "Management query from someone else", "private")
        out = self.ok(self.c["student"].get("/ins/search", query="q=management"))
        self.assertIn("programme", out["groups"])
        self.assertIn("course", out["groups"])
        self.assertEqual(len(out["groups"]["my_request"]), 1)
        self.assertEqual(self.c["student"].get("/ins/search", query="q=x")["status"], 422)
        self.assertEqual(self.ok(self.c["student"].get("/ins/search", query="q=finance&kinds=office"))["groups"]["office"][0]["key"], "fin")

    def test_INS018_csv_export_neutralises_formulas_is_role_gated_and_logged(self):
        self.app.ins.desk.create(self.users["student"], "student_support", "=HYPERLINK(\"http://evil\",\"x\")", "body text for the request")
        r = self.c["staff"].get("/ins/export/requests.csv")
        self.assertEqual(r["status"], 200)
        self.assertIn(b"'=HYPERLINK", r["raw"])
        self.assertNotIn(b",=HYPERLINK", r["raw"])
        self.assertTrue(r["raw"].startswith(b"\xef\xbb\xbfid,time"))
        self.assertEqual(self.c["student"].get("/ins/export/requests.csv")["status"], 403)
        self.assertEqual(self.c["staff"].get("/ins/export/nothing.csv")["status"], 422)
        self.assertEqual(self.ok(self.c["staff"].get("/ins/exports"))["exports"][0]["kind"], "requests")


class PortalAnswers(IntgBase):
    def setUp(self):
        super().setUp()
        self.app.db.execute("UPDATE users SET external_id='S001' WHERE id=?", [self.users["student"].user_id])
        self.mock.set("/api/students/S001/record", {"fees": {"balance": 8000, "currency": "KES", "due_date": "2026-12-20"}, "status": "registered", "term": 3})

    def test_INS_the_assistant_answers_personal_record_questions_from_the_portal_with_consent_only(self):
        c = self.c["student"]
        a = self.ok(c.post("/ins/ask", {"question": "What is my fee balance?"}))
        self.assertEqual(a["status"], "partial")
        self.assertIn("permission", a["answer"])
        self.ok(c.post("/sec/consent/portal_record_access/grant"))
        b = self.ok(c.post("/ins/ask", {"question": "What is my fee balance?"}))
        self.assertEqual(b["status"], "answered")
        self.assertIn("KES 8,000.00", b["answer"])
        self.assertEqual(b["personal_record"]["kind"], "fees")
        blocked = self.ok(self.c["student2"].post("/ins/ask", {"question": "What is the fee balance of Amina?"}))
        self.assertEqual(blocked["status"], "blocked")
        stored = self.app.db.one("SELECT structured FROM ins_questions WHERE id=?", [b["question_id"]])["structured"]
        self.assertIn("8,000", stored)
