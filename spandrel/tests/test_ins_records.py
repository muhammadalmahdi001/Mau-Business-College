"""INS001: record store lifecycle, routing, assistant safety and composition."""
import unittest

from silas.errors import Conflict, Forbidden, NotFound, ValidationError
from silas.ins.common import DOMAINS, asks_other_persons_record, is_crisis, parse_date
from silas.ins.records import diff_data
from tests.ins_base import InsBase


class RecordLifecycle(InsBase):
    def test_INS001_draft_submit_approve_makes_a_record_live_only_after_approval(self):
        s = self.ins.store
        r = s.put(self.p["staff"], "course", "BUS101", {"title": "Principles", "credits": 3})
        self.assertEqual(r["status"], "draft")
        with self.assertRaises(NotFound):
            s.get(self.p["student"], "course", "BUS101")
        self.assertEqual(s.live(self.t, "course"), [])
        s.submit(self.p["staff"], "course", "BUS101")
        self.assertEqual(s.live(self.t, "course"), [])
        s.approve(self.p["registrar"], "course", "BUS101", "ok")
        self.assertEqual(s.get(self.p["student"], "course", "BUS101")["title"], "Principles")

    def test_INS001_author_cannot_approve_own_record_and_staff_cannot_approve(self):
        s = self.ins.store
        s.put(self.p["registrar"], "course", "BUS101", {"title": "x", "credits": 3}, submit=True) if False else None
        s.put(self.p["staff"], "course", "BUS101", {"title": "x", "credits": 3}, submit=True)
        with self.assertRaises(Forbidden):
            s.approve(self.p["staff"], "course", "BUS101")
        with self.assertRaises(Forbidden):
            s.approve(self.p["student"], "course", "BUS101")

    def test_INS001_registrar_authoring_blocks_registrar_approval_but_admin_can_approve(self):
        s = self.ins.store
        s.put(self.p["registrar"], "course", "BUS101", {"title": "x", "credits": 3}, submit=True)
        with self.assertRaises(Forbidden) as cm:
            s.approve(self.p["registrar"], "course", "BUS101")
        self.assertTrue(cm.exception.detail["separation_of_duties"])
        s.approve(self.p["admin"], "course", "BUS101")

    def test_INS001_editing_an_approved_record_keeps_the_old_version_live_until_the_new_one_is_approved(self):
        self.put("course", "BUS101", {"title": "Old title", "credits": 3})
        s = self.ins.store
        s.put(self.p["staff"], "course", "BUS101", {"title": "New title", "credits": 4}, submit=True)
        self.assertEqual(s.live_one(self.t, "course", "BUS101").data["title"], "New title" if False else "Old title")
        s.approve(self.p["registrar"], "course", "BUS101")
        rec = s.live_one(self.t, "course", "BUS101")
        self.assertEqual((rec.version, rec.data["credits"]), (2, 4))
        vs = {v["version"]: v for v in s.versions(self.p["staff"], "course", "BUS101")}
        self.assertEqual(vs[1]["status"], "superseded")
        self.assertTrue(vs[2]["live"])

    def test_INS001_pending_record_cannot_be_edited_and_rejection_returns_it_for_editing(self):
        s = self.ins.store
        s.put(self.p["staff"], "course", "BUS101", {"title": "x", "credits": 3}, submit=True)
        with self.assertRaises(Conflict):
            s.put(self.p["staff"], "course", "BUS101", {"title": "y", "credits": 3})
        with self.assertRaises(ValidationError):
            s.reject(self.p["registrar"], "course", "BUS101", "no")
        s.reject(self.p["registrar"], "course", "BUS101", "credits look wrong")
        r = s.put(self.p["staff"], "course", "BUS101", {"title": "y", "credits": 2})
        self.assertEqual((r["status"], r["version"]), ("draft", 1))

    def test_INS001_retire_rollback_and_diff(self):
        self.put("course", "BUS101", {"title": "A", "credits": 3})
        s = self.ins.store
        s.put(self.p["staff"], "course", "BUS101", {"title": "B", "credits": 5, "prerequisites": ["BUS100"]}, submit=True)
        s.approve(self.p["registrar"], "course", "BUS101")
        d = s.diff(self.p["staff"], "course", "BUS101", 1, 2)
        paths = {c["path"]: c["change"] for c in d["changes"]}
        self.assertEqual(paths["credits"], "changed")
        self.assertEqual(paths["prerequisites"], "changed")
        rb = s.rollback(self.p["staff"], "course", "BUS101", 1)
        self.assertEqual((rb["version"], rb["status"], rb["data"]["credits"]), (3, "draft", 3))
        s.retire(self.p["registrar"], "course", "BUS101", "withdrawn")
        self.assertEqual(s.live(self.t, "course"), [])

    def test_INS001_effective_dates_control_when_a_record_is_in_force(self):
        s = self.ins.store
        s.put(self.p["staff"], "fee_item", "F", {"name": "Fee", "category": "tuition", "amount": 100}, effective_from=self.today + 10 * 86400, submit=True)
        s.approve(self.p["registrar"], "fee_item", "F")
        self.assertEqual(s.live(self.t, "fee_item"), [])
        self.assertEqual(len(s.live(self.t, "fee_item", at=self.today + 11 * 86400)), 1)
        with self.assertRaises(NotFound):
            s.get(self.p["student"], "fee_item", "F")
        with self.assertRaises(ValidationError):
            s.put(self.p["staff"], "fee_item", "G", {"name": "Fee", "category": "tuition", "amount": 1}, effective_from=self.today + 5, effective_to=self.today)

    def test_INS001_validation_rejects_bad_data_with_the_field_named(self):
        s = self.ins.store
        for kind, data in (("calendar_event", {"category": "term", "start": "2026-13-40"}), ("fee_item", {"name": "x", "category": "tuition", "amount": -5}), ("course", {"title": "x"}),
                           ("assessment_scheme", {"components": [{"name": "a", "kind": "cat", "weight": 50}]}), ("grading_scale", {"bands": [{"min": 50, "grade": "A"}]}),
                           ("programme", {"name": "x", "level": "wizard", "duration_months": 12})):
            with self.assertRaises(ValidationError, msg=kind):
                s.put(self.p["staff"], kind, "K1", data)
        with self.assertRaises(ValidationError):
            s.put(self.p["staff"], "nonsense", "K", {})
        with self.assertRaises(ValidationError):
            s.put(self.p["staff"], "course", "bad key!", {"title": "x", "credits": 1})

    def test_INS001_students_cannot_write_and_see_only_live_records(self):
        with self.assertRaises(Forbidden):
            self.ins.store.put(self.p["student"], "course", "BUS101", {"title": "x", "credits": 3})
        self.ins.store.put(self.p["staff"], "course", "BUS101", {"title": "x", "credits": 3})
        self.assertEqual(self.ins.store.list(self.p["student"], "course")["total"], 0)
        self.assertEqual(self.ins.store.list(self.p["staff"], "course")["total"], 1)

    def test_INS001_bulk_import_reports_each_failure_and_approval_respects_separation(self):
        items = [{"key": "ABC401", "data": {"title": "Alpha", "credits": 3}}, {"key": "ABC402", "data": {"title": "Beta"}}, {"key": "ABC403", "data": {"title": "Gamma", "credits": 2}}]
        r = self.ins.store.bulk_put(self.p["registrar"], "course", items, approve=True)
        self.assertEqual((r["imported"], r["failed"]), (2, 1))
        self.assertIn("credits", r["results"][1]["error"])
        self.assertIn("cannot approve", r["results"][0]["warning"])
        self.assertEqual({x.key for x in self.ins.store.live(self.t, "course")}, set())  # authored by the registrar: pending, not self-approved
        fresh = [{"key": "ABC501", "data": {"title": "Delta", "credits": 3}}, {"key": "ABC502", "data": {"title": "Echo", "credits": 3}}]
        r2 = self.ins.store.bulk_put(self.p["staff"], "course", fresh, submit=True)
        self.assertEqual((r2["imported"], r2["results"][0]["status"]), (2, "pending"))
        r3 = self.ins.store.bulk_put(self.p["staff"], "course", items[:1], submit=True)  # still pending from the registrar's import
        self.assertEqual(r3["failed"], 1)

    def test_INS001_review_due_finds_expired_and_expiring_records(self):
        s = self.ins.store
        s.put(self.p["staff"], "fee_item", "OLD", {"name": "Old", "category": "other", "amount": 1}, effective_to=self.today + 10 * 86400, submit=True)
        s.approve(self.p["registrar"], "fee_item", "OLD")
        due = s.review_due(self.p["staff"])
        self.assertEqual([x["key"] for x in due["expiring"]], ["OLD"])
        self.assertEqual(s.stats(self.p["staff"])["live"]["fee_item"], 1)

    def test_INS001_diff_data_matches_list_items_by_identity(self):
        a = {"units": [{"code": "A", "term": 1}, {"code": "B", "term": 2}]}
        b = {"units": [{"code": "A", "term": 2}, {"code": "C", "term": 1}]}
        ch = {(c["path"], c["change"]) for c in diff_data(a, b)}
        self.assertEqual(ch, {("units[A].term", "changed"), ("units[B]", "removed"), ("units[C]", "added")})

    def test_INS001_export_includes_all_live_records(self):
        self.seed_calendar()
        ex = self.ins.store.export(self.p["staff"], ["calendar_event"])
        self.assertEqual(ex["count"], 7)


class Routing(InsBase):
    def setUp(self):
        super().setUp()
        self.seed_calendar(); self.seed_academic()

    def route(self, q, prev=None, who="student"):
        return self.ins.router.classify(self.p[who], q, previous_domain=prev)

    def test_INS001_questions_are_routed_to_the_right_domain_with_evidence(self):
        cases = {"When does term 2 start?": "calendar", "How much is the tuition fee for DBM?": "fees", "What are the prerequisites for BUS201?": "course", "Can I qualify for DBM with mean grade C?": "admission",
                 "How do I register for units?": "registration", "What is the pass mark?": "assessment", "How is the WiFi password reset?": "ict", "Where can I borrow a book?": "library",
                 "I am stressed and anxious": "student_support", "What does the code of conduct say about plagiarism?": "policy"}
        for q, dom in cases.items():
            self.assertEqual(self.route(q).primary, dom, q)
        self.assertTrue(self.route("When does term 2 start?").scores[0]["evidence"])

    def test_INS001_entities_are_extracted(self):
        e = self.route("Does BUS201 need BUS101? I paid KES 45,000 on 12 March 2026 for DBM in term 2 of 2026/2027").entities
        self.assertEqual(e.course_codes, ["BUS201", "BUS101"])
        self.assertEqual([str(a) for a in e.amounts], ["45000"])
        self.assertEqual(e.programmes, ["DBM"])
        self.assertEqual((e.terms, e.academic_years), ([2], ["2026/2027"]))
        self.assertEqual(len(e.dates), 1)

    def test_INS001_follow_up_inherits_the_previous_domain(self):
        r = self.route("and for the evening class?", prev="fees")
        self.assertEqual((r.primary, r.follow_up), ("fees", True))
        self.assertFalse(self.route("When does term 2 start?", prev="fees").follow_up)

    def test_INS001_staff_only_domains_are_restricted_for_students(self):
        r = self.route("Help me with marks submission and moderation")
        self.assertEqual(r.restricted, "trainer_support")
        self.assertIsNone(self.route("Help me with marks submission and moderation", who="trainer").restricted)

    def test_INS001_unknown_questions_route_to_general_and_explicit_domain_wins(self):
        self.assertEqual(self.route("zebra giraffe lion").primary, "general")
        self.assertEqual(self.ins.router.classify(self.p["student"], "anything", forced="fees").primary, "fees")
        with self.assertRaises(ValidationError):
            self.ins.router.classify(self.p["student"], "x y", forced="nope")

    def test_INS001_every_domain_has_a_feature_code_and_office(self):
        codes = {d["code"] for d in DOMAINS.values()}
        self.assertEqual(len(codes), len(DOMAINS))
        for d in DOMAINS.values():
            self.assertTrue(d["office"])


class Safety(unittest.TestCase):
    def test_INS001_crisis_and_third_party_detection(self):
        self.assertTrue(is_crisis("I want to end my life"))
        self.assertTrue(is_crisis("I think about suicide"))
        self.assertFalse(is_crisis("When is the end of term?"))
        self.assertTrue(asks_other_persons_record("What are John's marks?"))
        self.assertTrue(asks_other_persons_record("give me student number ADM/2023/145 results"))
        self.assertFalse(asks_other_persons_record("Is a student allowed a mobile phone?"))
        self.assertIsNotNone(parse_date("12 March 2026"))
        self.assertIsNone(parse_date("31 February 2026"))


class AssistantPipeline(InsBase):
    def setUp(self):
        super().setUp()
        self.seed_calendar(); self.seed_academic(); self.seed_services()
        self.doc = self.seed_policy_doc()

    def ask(self, q, who="student", **kw):
        return self.ins.assistant.ask(self.p[who], q, **kw)

    def test_INS001_structured_answer_cites_the_record_and_version(self):
        r = self.ask("How long is the Diploma in Business Management?")
        self.assertEqual((r["domain"], r["status"]), ("programme", "answered"))
        self.assertIn("24 months" if False else "2 years", r["answer"])
        self.assertEqual(r["sources"][0]["kind"], "programme")
        self.assertEqual(r["sources"][0]["version"], 1)

    def test_INS001_document_answer_carries_clause_and_version(self):
        r = self.ask("What does the policy say about mobile phones in exams?")
        kb = [f for f in r["findings"] if not f["structured"]]
        self.assertTrue(kb)
        self.assertIn("2.2", kb[0]["text"])
        self.assertEqual(kb[0]["source"]["type"], "kb")

    def test_INS001_unknown_topic_abstains_and_names_the_office_without_guessing(self):
        r = self.ask("What is the college's policy on keeping alpacas on campus?")
        self.assertIn(r["status"], ("abstained", "partial"))
        if r["status"] == "abstained":
            self.assertIn("will not guess", r["answer"])
        self.assertTrue(r["office"]["name"])

    def test_INS001_crisis_message_gets_a_human_referral_and_is_never_stored_as_text(self):
        r = self.ask("I want to kill myself")
        self.assertEqual((r["status"], r["urgent"]), ("referred", True))
        self.assertIn("999", r["answer"])
        row = self.app.db.one("SELECT question,sensitive FROM ins_questions WHERE id=?", [r["question_id"]])
        self.assertEqual(row["sensitive"], 1)
        self.assertNotIn("kill", row["question"])
        self.assertEqual(self.ins.assistant.history(self.p["student"]), [])

    def test_INS001_other_peoples_records_are_refused(self):
        r = self.ask("What are Mary's marks in BUS101?")
        self.assertEqual(r["status"], "blocked")

    def test_INS001_personal_data_is_scrubbed_before_logging(self):
        r = self.ask("My email is jane@example.com and phone 0712345678, when does term start?")
        row = self.app.db.one("SELECT question FROM ins_questions WHERE id=?", [r["question_id"]])
        self.assertNotIn("jane@example.com", row["question"])
        self.assertNotIn("0712345678", row["question"])
        self.assertIn("privacy_note", r)

    def test_INS001_session_follow_up_uses_the_previous_domain(self):
        self.ask("How much is the tuition fee for DBM?", session_id="s1")
        r = self.ask("and the registration fee?", session_id="s1")
        self.assertEqual(r["domain"], "fees")

    def test_INS001_restricted_domain_explains_instead_of_answering(self):
        r = self.ask("How do I submit marks and do moderation?")
        self.assertEqual(r["status"], "restricted")

    def test_INS001_feedback_and_history_belong_to_the_user(self):
        r = self.ask("When does term start?")
        self.ins.assistant.feedback(self.p["student"], r["question_id"], True, "thanks")
        with self.assertRaises(NotFound):
            self.ins.assistant.feedback(self.p["student2"], r["question_id"], True)
        h = self.ins.assistant.history(self.p["student"])
        self.assertEqual((len(h), h[0]["feedback"]), (1, 1))
        self.assertEqual(self.ins.assistant.history(self.p["student2"]), [])
        self.assertEqual(self.ins.assistant.delete_history(self.p["student"])["deleted"], 1)

    def test_INS001_model_rewording_is_rejected_when_it_invents_a_number(self):
        a = self.ins.assistant
        from silas.ins.common import Finding
        fs = [Finding("fees", "fee_item", "Tuition is KES 45,000.00 per term.")]
        self.assertEqual(a.validate_rewrite("Tuition is KES 45,000.00 each term.", fs, "how much"), [])
        bad = a.validate_rewrite("Tuition is KES 40,000 each term; call 0700111222.", fs, "how much")
        self.assertTrue(any("40,000" in b for b in bad) and any("0700111222" in b for b in bad))

    def test_INS001_as_of_is_honoured_for_staff_only(self):
        far = self.d(60)
        r = self.ask("Which week of term are we in?", who="staff", as_of=parse_date(far))
        r2 = self.ask("Which week of term are we in?", as_of=parse_date(far))
        self.assertNotEqual(r["answer"], r2["answer"])

    def test_INS001_question_length_and_empty_input_are_validated(self):
        with self.assertRaises(ValidationError):
            self.ask("")
        with self.assertRaises(ValidationError):
            self.ask("x" * 1600)

    def test_INS001_old_questions_are_purged_after_retention(self):
        r = self.ask("When does term start?")
        self.app.db.execute("UPDATE ins_questions SET created_at=? WHERE id=?", [self.today - 400 * 86400, r["question_id"]])
        self.assertEqual(self.ins.assistant.purge(), 1)


if __name__ == "__main__":
    unittest.main()
