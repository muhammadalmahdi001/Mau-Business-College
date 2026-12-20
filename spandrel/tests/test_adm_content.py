"""ADM018 knowledge dashboard, ADM019 document management, ADM020 conversation moderation, ADM021 feedback management, ADM023 prompt management."""
import json
import time
import unittest

from silas.errors import Conflict, Forbidden, NotFound, ValidationError
from tests.adm_base import AdmBase


class Knowledge(AdmBase):
    def doc(self, title, state="approved", doc_type="policy", classification="internal", age=0):
        import uuid
        sid = self.app.db.scalar("SELECT id FROM knowledge_sources WHERE tenant_id=? LIMIT 1", [self.t])
        if not sid:
            sid = "src_" + uuid.uuid4().hex[:10]
            self.app.db.insert("knowledge_sources", {"id": sid, "tenant_id": self.t, "name": "Registry", "kind": "upload", "created_at": time.time()})
        did = "doc_" + uuid.uuid4().hex[:12]
        t = time.time() - age
        self.app.db.insert("documents", {"id": did, "tenant_id": self.t, "source_id": sid, "title": title, "doc_type": doc_type, "approval_state": state, "classification": classification, "current_version": 1, "sha256": uuid.uuid4().hex, "created_at": t, "updated_at": t})
        self.app.db.insert("chunks", {"id": "chk_" + uuid.uuid4().hex[:12], "tenant_id": self.t, "document_id": did, "version": 1, "ordinal": 0, "text": "x", "token_count": 1, "active": 1})
        return did

    def test_ADM018_dashboard_counts_states_classes_staleness_and_unanswered_topics(self):
        self.doc("Exam policy")
        self.doc("Old handbook", age=400 * 86400)
        self.doc("Draft fees", state="pending", doc_type="fees")
        d = self.h.knowledge.dashboard(self.t)
        self.assertEqual(d["documents"], 3)
        self.assertEqual(d["by_state"], {"approved": 2, "pending": 1})
        self.assertEqual(d["waiting_for_approval"], 1)
        self.assertEqual(d["stale_over_1y"], 1)
        self.assertEqual(d["active_chunks"], 3)
        self.assertEqual(d["sources"][0]["docs"], 3)

    def test_ADM019_documents_filter_and_search(self):
        self.doc("Exam policy")
        self.doc("Fee schedule", doc_type="fees", classification="restricted")
        self.assertEqual(self.h.knowledge.documents(self.u["admin"], doc_type="fees")["total"], 1)
        self.assertEqual(self.h.knowledge.documents(self.u["admin"], q="EXAM")["documents"][0]["title"], "Exam policy")
        self.assertEqual(self.h.knowledge.documents(self.u["admin"], classification="restricted")["total"], 1)
        self.assertEqual(self.h.knowledge.documents(self.u["admin"])["documents"][0]["chunks"], 1)

    def test_ADM019_bulk_archive_is_dry_run_first_and_deactivates_chunks(self):
        a, b = self.doc("A"), self.doc("B", state="archived")
        dry = self.h.knowledge.bulk_archive(self.u["admin"], [a, b, "doc_missing"], "retired material", dry_run=True)
        self.assertEqual([d["id"] for d in dry["would_archive"]], [a])
        self.assertEqual(dry["already_archived"], [b])
        self.assertEqual(dry["not_found"], ["doc_missing"])
        self.assertEqual(self.app.db.scalar("SELECT approval_state FROM documents WHERE id=?", [a]), "approved")
        done = self.h.knowledge.bulk_archive(self.u["admin"], [a], "retired material", dry_run=False)
        self.assertEqual(len(done["archived"]), 1)
        self.assertEqual(self.app.db.scalar("SELECT approval_state FROM documents WHERE id=?", [a]), "archived")
        self.assertEqual(self.app.db.scalar("SELECT COUNT(*) FROM chunks WHERE document_id=? AND active=1", [a], default=0), 0)
        with self.assertRaises(ValidationError):
            self.h.knowledge.bulk_archive(self.u["admin"], [a], "no")
        with self.assertRaises(ValidationError):
            self.h.knowledge.bulk_archive(self.u["admin"], [], "valid reason")


class Moderation(AdmBase):
    def test_ADM020_anyone_can_report_their_own_conversation_but_not_someone_elses(self):
        cid, mids = self.conversation("student")
        r = self.h.moderation.report(self.u["student"], cid, message_id=mids[1], reason="gave me wrong dates", category="inaccurate")
        self.assertEqual(r["status"], "open")
        with self.assertRaises(NotFound):
            self.h.moderation.report(self.u["trainer"], cid, reason="not mine to report")
        with self.assertRaises(ValidationError):
            self.h.moderation.report(self.u["student"], cid, reason="x")
        with self.assertRaises(ValidationError):
            self.h.moderation.report(self.u["student"], cid, reason="valid reason", category="spam")
        with self.assertRaises(NotFound):
            self.h.moderation.report(self.u["student"], cid, message_id="msg_nope", reason="valid reason")

    def test_ADM020_reading_a_conversation_needs_a_reason_is_logged_masks_identifiers_and_is_visible_to_the_person(self):
        cid, mids = self.conversation("student", ("my phone is 0712 345 678", "ok", "and my ID 12345678"))
        mod = self.h.moderation.report(self.u["student"], cid, reason="shared personal data", category="private_data")["id"]
        with self.assertRaises(ValidationError):
            self.h.moderation.view(self.u["registrar"], mod, "short")
        out = self.h.moderation.view(self.u["registrar"], mod, "checking a privacy complaint")
        text = " ".join(m["content"] for m in out["messages"])
        self.assertNotIn("0712 345 678", text)
        seen = self.h.moderation.my_views(self.u["student"])
        self.assertEqual(len(seen), 1)
        self.assertEqual((seen[0]["actor"], seen[0]["reason"]), (self.u["registrar"].user_id, "checking a privacy complaint"))
        self.assertEqual(self.h.moderation.my_views(self.u["trainer"]), [])

    def test_ADM020_decisions_are_one_shot_need_notes_and_cannot_be_made_by_the_reporter(self):
        cid, mids = self.conversation("student")
        mod = self.h.moderation.report(self.u["student"], cid, message_id=mids[1], reason="harmful advice", category="unsafe")["id"]
        with self.assertRaises(ValidationError):
            self.h.moderation.decide(self.u["registrar"], mod, "hide_message")
        with self.assertRaises(ValidationError):
            self.h.moderation.decide(self.u["registrar"], mod, "delete_everything")
        self.h.moderation.decide(self.u["registrar"], mod, "hide_message", "removed the unsafe answer")
        self.assertEqual(self.app.db.scalar("SELECT superseded FROM messages WHERE id=?", [mids[1]]), 1)
        with self.assertRaises(Conflict):
            self.h.moderation.decide(self.u["registrar"], mod, "dismiss")

    def test_ADM020_a_moderator_cannot_decide_their_own_report_unless_admin(self):
        cid, mids = self.conversation("registrar")
        mod = self.h.moderation.report(self.u["registrar"], cid, reason="reporting my own chat", category="other")["id"]
        with self.assertRaises(Forbidden):
            self.h.moderation.decide(self.u["registrar"], mod, "dismiss")
        self.assertEqual(self.h.moderation.decide(self.u["admin"], mod, "dismiss")["status"], "closed")

    def test_ADM020_warn_notifies_the_person_and_escalate_opens_a_security_incident(self):
        cid, mids = self.conversation("student")
        m1 = self.h.moderation.report(self.u["student"], cid, reason="needs a warning", category="harassment")["id"]
        self.h.moderation.decide(self.u["registrar"], m1, "warn_user", "please keep to the code of conduct")
        self.assertTrue(self.app.db.scalar("SELECT COUNT(*) FROM intg_notifications WHERE user_id=?", [self.u["student"].user_id], default=0))
        m2 = self.h.moderation.report(self.u["student"], cid, reason="serious problem here", category="unsafe")["id"]
        self.h.moderation.decide(self.u["registrar"], m2, "escalate", "needs the security officer")
        self.assertTrue(self.app.sec.incidents.list(self.u["admin"]))

    def test_ADM020_stats_and_queue_filters(self):
        cid, mids = self.conversation("student")
        a = self.h.moderation.report(self.u["student"], cid, reason="first problem", category="unsafe")["id"]
        self.h.moderation.report(self.u["student"], cid, reason="second problem", category="cheating")
        self.h.moderation.decide(self.u["registrar"], a, "dismiss")
        st = self.h.moderation.stats(self.t)
        self.assertEqual((st["reports"], st["open"], st["by_action"]), (2, 1, {"dismiss": 1}))
        self.assertEqual(len(self.h.moderation.queue(self.t, "open", "cheating")), 1)
        self.assertEqual(self.h.moderation.queue(self.t, "open", "unsafe"), [])


class Feedback(AdmBase):
    def test_ADM021_summary_aggregates_by_model_tag_and_day(self):
        cid, mids = self.conversation("student")
        self.feedback("student", mids[1], 1)
        self.feedback("trainer", mids[1], 1)
        self.feedback("staff", mids[1], -1, ["wrong", "outdated"])
        self.feedback("registrar", mids[1], -1, ["wrong"])
        s = self.h.feedback.summary(self.t)
        self.assertEqual((s["total"], s["positive"], s["negative"], s["satisfaction"]), (4, 2, 2, 0.5))
        self.assertEqual(s["negative_tags"], {"wrong": 2, "outdated": 1})
        self.assertEqual(s["by_model"]["stub-chat"]["responses_rated"], 4)

    def test_ADM021_review_queue_redacts_and_mark_reviewed_removes_items(self):
        cid, mids = self.conversation("student", ("q", "call me on 0712345678 for the answer"))
        fid = self.feedback("student", mids[1], -1, ["private"], comment="it leaked 0722000111")
        q = self.h.feedback.review_queue(self.u["admin"])
        self.assertEqual(len(q), 1)
        self.assertNotIn("0712345678", q[0]["answer_excerpt"])
        self.assertNotIn("0722000111", q[0]["comment"])
        self.h.feedback.mark_reviewed(self.u["admin"], fid, "fixed the source", "actioned")
        self.assertEqual(self.h.feedback.review_queue(self.u["admin"]), [])
        with self.assertRaises(ValidationError):
            self.h.feedback.mark_reviewed(self.u["admin"], fid, status="maybe")
        with self.assertRaises(NotFound):
            self.h.feedback.mark_reviewed(self.u["admin"], "fbk_nope")


class Prompts(AdmBase):
    BODY = "You are the college assistant. Answer {question} for a {role} politely."

    def test_ADM023_variables_are_extracted_and_rendering_is_safe(self):
        P = self.h.prompts
        P.create(self.u["admin"], "ins.answer", self.BODY)
        P.approve(self.u["registrar"], "ins.answer")
        self.assertEqual(P.get(self.t, "ins.answer")["versions"][0]["variables"], ["question", "role"])
        out = P.render(self.t, "ins.answer", {"question": "when {is} the exam}", "role": "student"})
        self.assertIn("when (is) the exam)", out)
        with self.assertRaises(ValidationError):
            P.render(self.t, "ins.answer", {"question": "x"})

    def test_ADM023_a_version_must_be_approved_by_someone_else_and_only_then_becomes_active(self):
        P = self.h.prompts
        P.create(self.u["admin"], "tone", "Be brief and polite when answering students.")
        self.assertIsNone(P.get(self.t, "tone")["body"])
        self.assertEqual(P.active(self.t, "tone", "DEFAULT"), "DEFAULT")
        with self.assertRaises(Forbidden):
            P.approve(self.u["admin"], "tone")
        P.approve(self.u["registrar"], "tone")
        self.assertEqual(P.active(self.t, "tone", "DEFAULT"), "Be brief and polite when answering students.")
        P.add_version(self.u["admin"], "tone", "Be brief, polite and precise when answering.", "added precision")
        self.assertEqual(P.active(self.t, "tone", "DEFAULT"), "Be brief and polite when answering students.")
        P.approve(self.u["registrar"], "tone")
        self.assertIn("precise", P.active(self.t, "tone", "DEFAULT"))
        self.assertEqual([v["status"] for v in P.get(self.t, "tone")["versions"]], ["active", "superseded"])

    def test_ADM023_rollback_creates_a_new_draft_with_the_old_text_and_diff_shows_changes(self):
        P = self.h.prompts
        P.create(self.u["admin"], "tone", "Version one of the prompt text here.")
        P.approve(self.u["registrar"], "tone")
        P.add_version(self.u["admin"], "tone", "Version two of the prompt text here.", "rewording")
        P.approve(self.u["registrar"], "tone")
        out = P.rollback(self.u["admin"], "tone", 1, "version two confused students")
        self.assertEqual(out["draft_version"], 3)
        self.assertIn("Version two", P.active(self.t, "tone", ""))
        P.approve(self.u["registrar"], "tone")
        self.assertIn("Version one", P.active(self.t, "tone", ""))
        d = P.diff(self.t, "tone", 1, 2)
        self.assertTrue(d["changed"])
        self.assertTrue(any(line.startswith("+Version two") for line in d["diff"]))
        with self.assertRaises(NotFound):
            P.diff(self.t, "tone", 1, 9)

    def test_ADM023_validation_of_keys_duplicates_and_notes(self):
        P = self.h.prompts
        for bad in ("Bad Key", "ab", "1abc", "x" * 70):
            with self.assertRaises(ValidationError):
                P.create(self.u["admin"], bad, self.BODY)
        P.create(self.u["admin"], "good.key", self.BODY)
        with self.assertRaises(Conflict):
            P.create(self.u["admin"], "good.key", self.BODY)
        with self.assertRaises(ValidationError):
            P.add_version(self.u["admin"], "good.key", self.BODY, "x")
        with self.assertRaises(NotFound):
            P.get(self.t, "missing.key")


if __name__ == "__main__":
    unittest.main()
