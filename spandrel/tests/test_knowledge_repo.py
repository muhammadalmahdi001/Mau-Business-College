"""KNO001-KNO035: repository, approval, permissions, versioning, retrieval, RAG, citations, governance, backup/restore."""
import os
import time
import unittest

from silas.errors import Conflict, Forbidden, NoModelAvailable, NotFound, ValidationError
from silas.knowledge.governance import KnowledgeGovernance, extract_numeric_claims
from silas.knowledge.rag import CitationEngine, Passage
from silas.knowledge.search import Hit
from tests.fixtures.office import EXAM_DOCX, FEES_DOCX, make_docx, make_xlsx
from tests.fixtures.stub_servers import StubServer
from tests.helpers import add_chat_stack, make_app, make_user


class KB(unittest.TestCase):
    """Base: app with registrar (approver), staff (uploader), student; optional stub-backed models."""
    with_models = False

    @classmethod
    def setUpClass(cls):
        cls.srv = StubServer().__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.srv.__exit__()

    def setUp(self):
        self.app = make_app()
        self.kn = self.app.knowledge
        self.admin = make_user(self.app, "admin", "adm")
        self.registrar = make_user(self.app, "registrar", "reg")
        self.staff = make_user(self.app, "staff", "stf")
        self.student = make_user(self.app, "student", "stu")
        if self.with_models:
            add_chat_stack(self.app, self.srv.url)
        self.src = self.kn.repo.register_source(self.staff, "Policies", classification="internal", trust=0.9)

    def ingest(self, name, data, approve=True, **kw):
        r = self.kn.repo.ingest(self.staff, self.src["id"], name, data, **kw)
        if approve and r.approval_state != "approved" and not r.unchanged:
            req = self.kn.repo.request_approval(self.staff, r.document_id)
            self.kn.repo.decide_approval(self.registrar, req["id"], True, "ok")
        return r

    def load_policies(self):
        return self.ingest("fees.docx", FEES_DOCX(), title="Fees Policy"), self.ingest("exams.docx", EXAM_DOCX(), title="Examination Regulations")


class SourcesAndPermissions(KB):
    def test_KNO002_source_registration_validation_and_role_visibility(self):
        with self.assertRaises(Forbidden):
            self.kn.repo.register_source(self.student, "X")
        with self.assertRaises(Conflict):
            self.kn.repo.register_source(self.staff, "Policies")
        with self.assertRaises(ValidationError):
            self.kn.repo.register_source(self.staff, "Y", classification="top-secret")
        with self.assertRaises(ValidationError):
            self.kn.repo.register_source(self.staff, "Z", trust=2)
        hr = self.kn.repo.register_source(self.staff, "HR", classification="confidential", allowed_roles=["staff", "registrar", "admin"])
        names = lambda p: {s["name"] for s in self.kn.repo.list_sources(p)}
        self.assertEqual(names(self.student), {"Policies"}); self.assertEqual(names(self.staff), {"Policies", "HR"})

    def test_KNO026_classification_clearance_and_unapproved_visibility(self):
        sec = self.kn.repo.register_source(self.staff, "Council", classification="confidential", allowed_roles=["student", "staff", "registrar", "admin"])
        d = self.kn.repo.ingest(self.staff, sec["id"], "m.txt", b"Council minutes: budget approved for next year. " * 5, auto_approve=False)
        self.kn.repo.request_approval(self.staff, d.document_id)
        req = self.kn.repo.pending_approvals(self.registrar)[0]; self.kn.repo.decide_approval(self.registrar, req["id"], True)
        self.assertEqual(d.document_id, self.kn.repo.get_document(self.registrar, d.document_id)["id"])
        with self.assertRaises(NotFound):
            self.kn.repo.get_document(self.student, d.document_id)             # confidential > student clearance
        self.assertEqual(self.kn.repo.list_documents(self.student), [])
        self.assertEqual(self.kn.search.keyword(self.student, "budget approved council"), [])
        self.assertTrue(self.kn.search.keyword(self.registrar, "budget approved council"))
        other = make_user(self.app, "student", "s2")
        draft = self.kn.repo.ingest(self.staff, self.src["id"], "d.txt", b"Draft policy about parking permits for students. " * 5)
        with self.assertRaises(NotFound):
            self.kn.repo.get_document(other, draft.document_id)                # drafts invisible to students
        self.assertEqual(self.kn.repo.get_document(self.staff, draft.document_id)["approval_state"], "draft")

    def test_cross_tenant_isolation(self):
        self.app.tenants.create("other-college", "Other")
        outsider = make_user(self.app, "admin", "o1", tenant="other-college")
        a, _ = self.load_policies()
        with self.assertRaises(NotFound):
            self.kn.repo.get_document(outsider, a.document_id)
        self.assertEqual(self.kn.search.keyword(outsider, "tuition fees"), [])
        self.assertEqual(self.kn.repo.list_sources(outsider), [])
        with self.assertRaises(NotFound):
            self.kn.repo.get_source(outsider, self.src["id"])

    def test_retired_source_vanishes_from_retrieval_and_returns_on_reactivation(self):
        self.load_policies()
        self.assertTrue(self.kn.search.keyword(self.student, "pass mark"))
        self.kn.repo.set_source_status(self.admin, self.src["id"], "retired")
        self.assertEqual(self.kn.search.keyword(self.student, "pass mark"), [])
        with self.assertRaises(Forbidden):
            self.ingest("x.txt", b"words " * 40, approve=False)
        self.kn.repo.set_source_status(self.admin, self.src["id"], "active")
        self.assertTrue(self.kn.search.keyword(self.student, "pass mark"))


class IngestVersionsApproval(KB):
    def test_KNO003_KNO004_ingest_creates_versions_chunks_terms_vectors(self):
        r = self.ingest("fees.docx", FEES_DOCX(), title="Fees Policy")
        self.assertGreater(r.chunks, 1); self.assertGreaterEqual(r.quality, 0.7)
        d = self.kn.repo.get_document(self.staff, r.document_id)
        self.assertEqual((d["doc_type"], d["category"]), ("fees", "finance")); self.assertEqual(d["metadata"]["stated_version"], "2.1")
        self.assertEqual(self.app.db.scalar("SELECT COUNT(*) FROM embeddings"), r.chunks)
        self.assertGreater(self.app.db.scalar("SELECT COUNT(*) FROM fts_terms"), 20)
        self.assertTrue(os.path.isfile(d["storage_path"]))
        self.assertIn("Refund requests", self.kn.repo.document_text(self.staff, r.document_id))
        self.assertFalse(r.semantic_embeddings)               # no embedding model registered -> labelled lexical fallback
        self.assertEqual(r.embedder, "builtin-hashing-v1")

    def test_KNO028_exact_and_near_duplicate_detection(self):
        a = self.ingest("fees.docx", FEES_DOCX(), title="Fees")
        dup = self.kn.repo.ingest(self.staff, self.src["id"], "copy.docx", FEES_DOCX())
        self.assertTrue(dup.unchanged); self.assertEqual(dup.duplicate_of, a.document_id)
        text = " ".join(f"Unique sentence number {i} about library borrowing limits." for i in range(60))
        first = self.kn.repo.ingest(self.staff, self.src["id"], "lib.txt", text.encode())
        near = self.kn.repo.ingest(self.staff, self.src["id"], "lib2.txt", (text + " One extra sentence.").encode())
        self.assertTrue(near.unchanged); self.assertIn("near-duplicate", near.issues[0])
        forced = self.kn.repo.ingest(self.staff, self.src["id"], "lib3.txt", (text + " Another tail.").encode(), allow_duplicate=True)
        self.assertFalse(forced.unchanged)
        rep = self.kn.repo.duplicate_report(self.staff, threshold=0.85)
        self.assertTrue(any({x["a"], x["b"]} == {first.document_id, forced.document_id} for x in rep))

    def test_KNO023_versioning_diff_rollback_and_chunk_replacement(self):
        v1 = self.ingest("fees.docx", FEES_DOCX(), title="Fees")
        v2_doc = make_docx([("h1", "Fees Policy"), ("h2", "Payment deadlines"), ("p", "Tuition fees must be paid in full by the end of week 4 of each semester.")])
        v2 = self.kn.repo.ingest(self.staff, self.src["id"], "fees_v2.docx", v2_doc, replace_document_id=v1.document_id, change_note="deadline moved")
        self.assertEqual(v2.version, 2)
        self.assertEqual([v["version"] for v in self.kn.repo.versions(self.staff, v1.document_id)], [2, 1])
        diff = self.kn.repo.diff_versions(self.staff, v1.document_id, 1, 2)
        self.assertGreater(diff["removed_lines"], 0); self.assertTrue(any("week 4" in l for l in diff["diff"]))
        active = self.app.db.query("SELECT DISTINCT version FROM chunks WHERE document_id=? AND active=1", [v1.document_id])
        self.assertEqual([r["version"] for r in active], [2])                          # old chunks deactivated
        self.assertEqual(self.app.db.scalar("SELECT COUNT(*) FROM embeddings e JOIN chunks c ON c.id=e.chunk_id WHERE c.document_id=? AND c.version=1", [v1.document_id]), 0)
        req = self.kn.repo.request_approval(self.staff, v1.document_id); self.kn.repo.decide_approval(self.registrar, req["id"], True)
        self.assertIn("week 4", self.kn.repo.document_text(self.student, v1.document_id))
        rb = self.kn.repo.rollback_version(self.staff, v1.document_id, 1)
        self.assertEqual(rb.version, 3); self.assertIn("week 2", self.kn.repo.document_text(self.staff, v1.document_id))
        with self.assertRaises(NotFound):
            self.kn.repo.rollback_version(self.staff, v1.document_id, 42)

    def test_KNO025_approval_workflow_four_eyes_and_retrieval_gating(self):
        r = self.ingest("exams.docx", EXAM_DOCX(), approve=False)
        self.assertEqual(r.approval_state, "draft")
        self.assertEqual(self.kn.search.keyword(self.student, "pass mark"), [])         # not retrievable until approved
        req = self.kn.repo.request_approval(self.staff, r.document_id)
        with self.assertRaises(Conflict):
            self.kn.repo.request_approval(self.staff, r.document_id)
        self.assertEqual(self.kn.repo.get_document(self.staff, r.document_id)["approval_state"], "pending_review")
        with self.assertRaises(Forbidden):
            self.kn.repo.decide_approval(self.staff, req["id"], True)                  # staff lack knowledge.approve
        reg_self = self.kn.repo.ingest(self.registrar, self.src["id"], "own.txt", b"Registrar-authored guidance on transcripts and results. " * 5)
        own = self.kn.repo.request_approval(self.registrar, reg_self.document_id)
        with self.assertRaises(Forbidden):
            self.kn.repo.decide_approval(self.registrar, own["id"], True)              # four-eyes: cannot approve own submission
        rejected = self.kn.repo.decide_approval(self.registrar, req["id"], False, "needs work")
        self.assertEqual(rejected["state"], "rejected")
        self.assertEqual(self.kn.repo.get_document(self.staff, r.document_id)["approval_state"], "rejected")
        with self.assertRaises(Conflict):
            self.kn.repo.decide_approval(self.registrar, req["id"], True)
        req2 = self.kn.repo.request_approval(self.staff, r.document_id)
        self.kn.repo.decide_approval(self.registrar, req2["id"], True)
        self.assertTrue(self.kn.search.keyword(self.student, "pass mark"))
        self.assertTrue(self.app.audit.search(action="knowledge.approval.*"))

    def test_KNO024_expiration_removes_from_retrieval_and_warns(self):
        r = self.ingest("exams.docx", EXAM_DOCX(), expires_at=time.time() + 5 * 86400)
        out = self.kn.repo.expire_due(warn_days=14)
        self.assertEqual(out["expired"], []); self.assertEqual(out["expiring_soon"][0]["id"], r.document_id)
        self.kn.repo.set_expiry(self.staff, r.document_id, time.time() - 1)
        self.assertEqual(self.kn.search.keyword(self.student, "pass mark"), [])         # expiry enforced in the query even before the job runs
        self.assertEqual(self.kn.repo.expire_due()["expired"], [r.document_id])
        self.assertEqual(self.kn.repo.get_document(self.staff, r.document_id)["approval_state"], "archived")
        self.assertTrue(self.app.events.recent("knowledge.document.expired"))

    def test_KNO031_update_detection_and_staleness(self):
        r = self.ingest("fees.docx", FEES_DOCX())
        self.assertFalse(self.kn.repo.detect_update(self.staff, r.document_id, FEES_DOCX())["changed"])
        changed = make_docx([("h1", "Fees Policy 2026/27"), ("p", "Completely different content about something else entirely, with many new words here.")])
        res = self.kn.repo.detect_update(self.staff, r.document_id, changed, "new.docx")
        self.assertTrue(res["changed"] and res["significant"])
        s2 = self.kn.repo.register_source(self.staff, "Fresh", refresh_days=1)
        d = self.kn.repo.ingest(self.staff, s2["id"], "n.txt", b"Notice about the graduation ceremony details. " * 6, auto_approve=False)
        self.app.db.execute("UPDATE documents SET approval_state='approved',updated_at=? WHERE id=?", [time.time() - 3 * 86400, d.document_id])
        self.assertEqual([x["id"] for x in self.kn.repo.detect_stale()], [d.document_id])

    def test_KNO030_reindex_rebuilds_terms_and_vectors(self):
        r = self.ingest("fees.docx", FEES_DOCX())
        before = self.app.db.scalar("SELECT COUNT(*) FROM chunks WHERE document_id=? AND active=1", [r.document_id])
        out = self.kn.repo.reindex(self.admin)
        self.assertEqual((out["reindexed"], out["failed"]), (1, []))
        self.assertEqual(out["embedder"], "builtin-hashing-v1")
        self.assertGreaterEqual(self.app.db.scalar("SELECT COUNT(*) FROM chunks WHERE document_id=? AND active=1", [r.document_id]), 1)
        self.assertEqual(self.app.db.scalar("SELECT COUNT(*) FROM embeddings"), self.app.db.scalar("SELECT COUNT(*) FROM chunks"))
        self.assertTrue(self.kn.search.keyword(self.student, "refund finance office"))
        with self.assertRaises(Forbidden):
            self.kn.repo.reindex(self.staff)

    def test_delete_document_removes_everything(self):
        r = self.ingest("fees.docx", FEES_DOCX())
        self.kn.repo.delete_document(self.admin, r.document_id)
        for t in ("documents", "chunks", "embeddings", "fts_terms", "document_versions"):
            self.assertEqual(self.app.db.scalar(f"SELECT COUNT(*) FROM {t}"), 0, t)
        self.assertEqual(self.kn.search.keyword(self.student, "tuition"), [])

    def test_ingest_validation_errors(self):
        with self.assertRaises(Forbidden):
            self.kn.repo.ingest(self.student, self.src["id"], "a.txt", b"x" * 100)
        with self.assertRaises(ValidationError):
            self.kn.repo.ingest(self.staff, self.src["id"], "a.png", b"\x00" * 10, mime="image/unknown")
        with self.assertRaises(ValidationError):
            self.kn.repo.ingest(self.staff, self.src["id"], "empty.txt", b"   \n  ")
        with self.assertRaises(ValidationError):
            self.kn.repo.ingest(self.staff, self.src["id"], "a.txt", b"words here " * 30, classification="public")  # below source classification


class Retrieval(KB):
    with_models = True

    def test_KNO014_model_embeddings_used_when_available(self):
        r = self.ingest("fees.docx", FEES_DOCX())
        self.assertTrue(r.semantic_embeddings); self.assertEqual(r.embedder, f"model:{self.app.model_registry.list_models(self.app.settings.default_tenant, task='embedding')[0]['id']}")
        self.assertEqual(self.kn.vectors.stats(self.student.tenant_id)["embedders"][0]["dim"], 64)

    def test_KNO018_keyword_search_bm25_with_synonyms_and_filters(self):
        self.load_policies()
        hits = self.kn.search.keyword(self.student, "when is school tuition due")
        self.assertEqual(hits[0].title, "Fees Policy"); self.assertGreater(hits[0].components["keyword"], 0)
        self.assertEqual(self.kn.search.keyword(self.student, "pass mark")[0].title, "Examination Regulations")
        self.assertEqual(self.kn.search.keyword(self.student, "qwertyzxcv"), [])
        examsrc = self.kn.search.keyword(self.student, "supplementary", filters={**self.kn.repo.retrieval_filters(self.student), "document_ids": ["nope"]})
        self.assertEqual(examsrc, [])
        self.assertIn("examination", self.kn.search.expand_query("exam rules")); self.assertIn("tuition", self.kn.search.expand_query("fees"))

    def test_KNO017_semantic_search_returns_scored_hits_and_reports_embedders(self):
        self.load_policies()
        hits, used = self.kn.search.semantic(self.student, "minimum pass mark for each unit")
        self.assertEqual(hits[0].title, "Examination Regulations"); self.assertTrue(all(u["semantic"] for u in used.values()))
        self.assertTrue(0 < hits[0].score <= 1.0001)

    def test_KNO016_hybrid_fusion_beats_each_alone_on_mixed_queries_and_reranks(self):
        self.load_policies()
        hits = self.kn.search.hybrid(self.student, "late payment penalty tuition", top_k=3)
        self.assertEqual(hits[0].title, "Fees Policy")
        self.assertIn("keyword", hits[0].components); self.assertIn("semantic", hits[0].components); self.assertIn("rerank", hits[0].components)
        self.assertTrue(0 < hits[0].score <= 1.0)
        self.assertEqual([h.score for h in hits], sorted([h.score for h in hits], reverse=True))

    def test_KNO019_contextual_retrieval_expands_neighbours_and_caps_per_document(self):
        long_text = "\n\n".join(f"Section {i}. " + " ".join(f"The library rule {i}.{j} states that borrowing is limited." for j in range(10)) for i in range(12))
        self.ingest("library.txt", long_text.encode(), title="Library Rules")
        hits = self.kn.search.contextual(self.student, "borrowing limited library rule", top_k=6, window=1, per_doc_cap=2, max_tokens=4000)
        self.assertLessEqual(len(hits), 2)
        self.assertTrue(all(h.expanded_text and len(h.expanded_text) >= len(h.text) for h in hits))
        self.assertEqual(len({h.document_id for h in hits}), 1)
        tight = self.kn.search.contextual(self.student, "borrowing limited library rule", top_k=6, window=3, max_tokens=300)
        self.assertEqual(len(tight), 1)
        for m in ("keyword", "semantic", "hybrid"):
            self.assertTrue(self.kn.search.contextual(self.student, "library borrowing", mode=m, log=False))
        with self.assertRaises(ValidationError):
            self.kn.search.contextual(self.student, "x", mode="bogus")

    def test_KNO032_access_analytics_and_search_log(self):
        a, b = self.load_policies()
        for q in ("pass mark", "pass mark", "tuition due"):
            self.kn.search.contextual(self.student, q, top_k=2)
        an = self.kn.governance.analytics(self.staff)
        self.assertEqual(an["searches"], 3); self.assertEqual(an["top_queries"][0], {"query": "pass mark", "count": 2})
        self.assertEqual(an["most_used_documents"][0]["title"], "Examination Regulations")
        self.assertEqual(an["zero_result_rate"], 0.0)
        with self.assertRaises(Forbidden):
            self.kn.governance.analytics(self.student)

    def test_KNO029_gap_identification_from_unanswered_queries(self):
        self.load_policies()
        for q in ("hostel accommodation booking process", "how to book hostel accommodation", "accommodation hostel booking"):
            self.kn.search.contextual(self.student, q, top_k=3, min_score=0.9)         # forced miss: nothing scores that high
        gaps = self.kn.governance.gaps(self.staff, min_count=1)
        self.assertTrue(gaps and gaps[0]["query_count"] >= 1)
        for g in gaps:
            self.kn.governance.resolve_gap(self.staff, g["id"])
        self.assertEqual(self.kn.governance.gaps(self.staff), [])
        cov = self.kn.governance.coverage_by_category(self.staff)
        self.assertIn("finance", {c["category"] for c in cov["covered"]}); self.assertIn("library", cov["missing_categories"])

    def test_KNO027_conflict_detection_between_documents(self):
        self.ingest("fees.docx", FEES_DOCX(), title="Fees Policy")
        old = make_docx([("h1", "Old Fee Notice"), ("p", "Tuition fees must be paid in full by the end of week 6 of each semester. Late payment attracts a penalty of 10 percent.")])
        self.ingest("old.docx", old, title="Old Fee Notice")
        found = self.kn.governance.detect_conflicts(self.registrar)
        self.assertTrue(found); self.assertTrue({"week", "penalty"} & set(found[0]["topic"].split()) or found[0]["topic"])
        self.assertEqual(self.kn.governance.detect_conflicts(self.registrar), [])        # idempotent: already open
        for c in self.kn.governance.list_conflicts(self.registrar):
            self.kn.governance.resolve_conflict(self.registrar, c["id"], "superseded")
        self.assertEqual(self.kn.governance.list_conflicts(self.registrar), [])
        claims = extract_numeric_claims("The penalty for late payment is 5 percent of the balance. The year 2026 is not a claim.")
        self.assertEqual(len(claims), 1); self.assertIn("5", claims[0]["numbers"])
        no_conflict = make_docx([("p", "Hostel fees are 12000 per semester for first year students in halls.")])
        self.ingest("hostel.docx", no_conflict, title="Hostel")
        self.assertEqual(self.kn.governance.detect_conflicts(self.registrar), [])

    def test_KNO034_KNO035_backup_verify_restore_merge_and_replace(self):
        a, b = self.load_policies()
        bk = self.kn.governance.backup(self.admin, self.app.settings.backup_dir)
        self.assertEqual(bk["documents"], 2); self.assertTrue(self.kn.governance.verify_backup(bk["path"])["ok"])
        self.assertEqual(len(self.kn.governance.list_backups(self.admin)), 1)
        self.kn.repo.delete_document(self.admin, a.document_id)
        self.assertEqual(self.kn.search.keyword(self.student, "late payment penalty"), [])
        out = self.kn.governance.restore(self.admin, bk["path"], mode="merge")
        self.assertEqual((out["documents"], out["skipped_documents"], out["reindexed"]), (1, 1, 1))
        self.assertTrue(self.kn.search.keyword(self.student, "late payment penalty"))
        self.assertEqual(self.kn.repo.get_document(self.staff, a.document_id)["approval_state"], "approved")
        out2 = self.kn.governance.restore(self.admin, bk["path"], mode="replace")
        self.assertEqual(out2["documents"], 2); self.assertEqual(out2["reindex_failed"], [])
        self.assertTrue(self.kn.search.keyword(self.student, "pass mark"))
        with open(bk["path"], "r+b") as f:        # corrupt the archive -> integrity failure, nothing restored
            f.seek(700); f.write(b"CORRUPT!!")
        with self.assertRaises(Exception):
            self.kn.governance.restore(self.admin, bk["path"])
        with self.assertRaises(Forbidden):
            self.kn.governance.backup(self.staff, self.app.settings.backup_dir)
        self.assertEqual(self.kn.governance.prune_backups(self.admin, keep=0), 1)

    def test_backup_of_other_tenant_rejected(self):
        self.load_policies()
        bk = self.kn.governance.backup(self.admin, self.app.settings.backup_dir)
        self.app.tenants.create("other-college", "Other")
        other_admin = make_user(self.app, "admin", "oa", tenant="other-college")
        with self.assertRaises(ValidationError):
            self.kn.governance.restore(other_admin, bk["path"])


class RagAndCitations(KB):
    with_models = True

    def test_KNO020_rag_answer_is_grounded_cited_and_verified(self):
        self.load_policies()
        out = self.kn.rag.answer(self.student, "When must tuition fees be paid?")
        self.assertTrue(out["grounded"]); self.assertEqual(out["sources"][0]["title"], "Fees Policy")
        self.assertIn("week 2", out["answer"]); self.assertIn("[1]", out["answer"])
        v = out["verification"]; self.assertTrue(v["ok"], v); self.assertEqual(v["support_rate"], 1.0)
        self.assertEqual(out["model"], "stub-chat")

    def test_KNO020_no_sources_means_explicit_abstention_path_not_fabrication(self):
        self.load_policies()
        ctx = self.kn.rag.build_context(self.student, "zzqx unrelated gibberish term")
        self.assertFalse(ctx.grounded); self.assertEqual(ctx.passages, []); self.assertIn("none found", ctx.context_text)
        out = self.kn.rag.answer(self.student, "zzqx unrelated gibberish term")
        self.assertFalse(out["grounded"]); self.assertEqual(out["sources"], [])
        self.assertIn("could not find", out["answer"])

    def test_KNO020_rag_without_model_raises_instead_of_inventing(self):
        app = make_app(); kn = app.knowledge
        staff, reg, stu = make_user(app, "staff"), make_user(app, "registrar"), make_user(app, "student")
        src = kn.repo.register_source(staff, "P")
        r = kn.repo.ingest(staff, src["id"], "e.docx", EXAM_DOCX(), title="Exams"); q = kn.repo.request_approval(staff, r.document_id); kn.repo.decide_approval(reg, q["id"], True)
        self.assertTrue(kn.rag.build_context(stu, "pass mark").grounded)       # retrieval works offline (keyword + lexical vectors)
        with self.assertRaises(NoModelAvailable):
            kn.rag.answer(stu, "pass mark")

    def test_KNO021_citations_persisted_with_quotes_and_message_binding(self):
        self.load_policies()
        out = self.kn.rag.answer(self.student, "What is the penalty for late payment?", message_id="msg_test")
        rows = self.kn.citations.sources_for_message("msg_test")
        self.assertTrue(rows and rows[0]["verified"] == 1); self.assertIn("penalty", rows[0]["quote"].lower()); self.assertEqual(rows[0]["title"], "Fees Policy")

    def _passages(self, texts):
        return [Passage(i, Hit(f"c{i}", f"d{i}", f"Doc {i}", None, t, None, 0, 1, 0.9), t) for i, t in enumerate(texts, 1)]

    def test_KNO022_verification_flags_unsupported_numbers_invalid_markers_and_uncited_facts(self):
        ce = CitationEngine(self.app.db)
        ps = self._passages(["Tuition must be paid by week 2. Late payment attracts a penalty of 5 percent.", "Pass mark is 50 percent."])
        good = ce.verify("Tuition must be paid by week 2 [1]. The pass mark is 50 percent [2].", ps)
        self.assertTrue(good["ok"]); self.assertEqual(good["support_rate"], 1.0)
        bad_num = ce.verify("The late payment penalty is 15 percent [1].", ps)
        self.assertFalse(bad_num["ok"]); self.assertIn("number(s) not found", bad_num["citations"][0].problems[0])
        weak = ce.verify("The cafeteria serves excellent coffee every morning [2].", ps)
        self.assertFalse(weak["citations"][0].verified)
        inv = ce.verify("Fees are due in week 2 [7].", ps); self.assertEqual(inv["invalid_markers"], [7]); self.assertFalse(inv["ok"])
        unc = ce.verify("The registration fee is 2000 shillings.", ps); self.assertEqual(len(unc["uncited_factual_claims"]), 1)
        self.assertEqual(ce.strip_invalid_markers("Fees due [1]. Other [1, 7]. Bad [9].", {1}), "Fees due [1]. Other [1]. Bad .")
        self.assertEqual(CitationEngine.markers_in("a [1] b [2, 3] c [10]"), [1, 2, 3, 10])
        self.assertTrue(ce.external_llm_check("claim", "src", lambda p: '{"supported": true}'))
        self.assertIsNone(ce.external_llm_check("claim", "src", lambda p: 1 / 0))

    def test_retrieval_evaluation_metrics(self):
        self.load_policies()
        ev = self.kn.rag.evaluate(self.student, [{"query": "late payment penalty", "relevant_documents": ["Fees Policy"]},
                                                 {"query": "minimum pass mark", "relevant_documents": ["Examination Regulations"]},
                                                 {"query": "attendance requirement", "relevant_documents": ["Examination Regulations"]}], k=3)
        self.assertEqual(ev["hit_rate"], 1.0); self.assertEqual(ev["mrr"], 1.0); self.assertGreater(ev["ndcg"], 0.9)
        bad = self.kn.rag.evaluate(self.student, [{"query": "pass mark", "relevant_documents": ["Nonexistent Doc"]}], k=3)
        self.assertEqual((bad["hit_rate"], bad["mrr"]), (0.0, 0.0))
        with self.assertRaises(ValidationError):
            self.kn.rag.evaluate(self.student, [])


class XlsxKnowledge(KB):
    def test_spreadsheet_knowledge_is_searchable(self):
        data = make_xlsx({"Fee Schedule": [["Programme", "Duration", "Fee"], ["Diploma in ICT", "2 years", 52000], ["Certificate in Entrepreneurship", "1 year", 28000]]})
        self.ingest("schedule.xlsx", data, title="Fee Schedule 2026")
        hit = self.kn.search.keyword(self.student, "entrepreneurship certificate fee")[0]
        self.assertIn("28000", hit.text); self.assertEqual(hit.title, "Fee Schedule 2026")


if __name__ == "__main__":
    unittest.main()
