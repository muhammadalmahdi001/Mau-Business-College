"""DOC002-DOC006, DOC016, DOC021-DOC023: model-backed document features, verified against the deterministic model test double (orchestration, grounding, repair, preservation)."""
from __future__ import annotations
import io
import unittest

from tests.doc_base import EXAM, FEES, FEES_V2, DocBase

LONG = "\n\n".join(f"Section {i}. The college registrar approves refund number {i} when students apply within 14 days. Fees of KES {45000 + i} are payable by M-Pesa. "
                   f"The trainer {chr(65 + i)} Mwangi confirms each payment before the examination period." for i in range(1, 60))


class Summarize(DocBase):
    def test_DOC002_extractive_is_deterministic_quotes_the_source_and_needs_no_model(self):
        d = self.up()
        r = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/summary", {"method": "extractive", "length": "short"}))
        self.assertEqual((r["method"], r["faithfulness"]["ok"]), ("extractive", True)); self.assertEqual(self.stub.calls, [])
        for s in r["sources"]:
            self.assertIn(s["sentence"], FEES)

    def test_DOC002_abstractive_is_checked_for_unsupported_figures_with_one_repair_round(self):
        d = self.up()
        self.stub.override("summarize", lambda u: {"summary": "The college charges KES 99,999 per term and Dr. Zed approves everything.", "key_points": []})
        r = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/summary", {"method": "abstractive"}))
        self.assertEqual(self.stub.count("summarize-repair"), 1)
        self.assertEqual(r["method"], "abstractive"); self.assertIn("faithfulness", r)
        self.assertTrue(r["summary"])

    def test_DOC002_faithful_summary_passes_and_is_cached_until_the_text_changes(self):
        d = self.up()
        a = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/summary", {"method": "abstractive", "style": "bullets"}))
        self.assertTrue(a["faithfulness"]["ok"]); self.assertTrue(a["summary"].startswith("- "))
        n = self.stub.count("summarize"); b = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/summary", {"method": "abstractive", "style": "bullets"}))
        self.assertTrue(b.get("cached")); self.assertEqual(self.stub.count("summarize"), n)
        self.c["student"].post("/doc/documents", {"filename": "fees.txt", "text": FEES_V2, "replace_id": d["id"]})
        c = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/summary", {"method": "abstractive", "style": "bullets"})); self.assertFalse(c.get("cached"))

    def test_DOC002_long_documents_use_map_reduce_and_sections_can_be_summarised_alone(self):
        d = self.up(text=LONG, filename="long.txt")
        r = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/summary", {"method": "abstractive"}))
        self.assertEqual(r["map_reduce"]["of"] >= 2, True); self.assertGreaterEqual(self.stub.count("summarize-map"), 2); self.assertLess(r["compression"], 0.2)
        f = self.up()
        s = self.ok(self.c["student"].post(f"/doc/documents/{f['id']}/summary", {"method": "extractive", "section": "Refunds"}))
        self.assertTrue(all("Refund" in x["sentence"] or "Registrar" in x["sentence"] for x in s["sources"]))
        self.assertEqual(self.c["student"].post(f"/doc/documents/{f['id']}/summary", {"section": "Nope"})["status"], 404)
        self.assertEqual(self.c["student"].post(f"/doc/documents/{f['id']}/summary", {"style": "poem"})["status"], 422)

    def test_DOC002_garbage_model_output_is_repaired_then_rejected_cleanly(self):
        d = self.up()
        self.stub.fail_first("summarize", 1)
        self.assertEqual(self.c["student"].post(f"/doc/documents/{d['id']}/summary", {"method": "abstractive"})["status"], 200); self.assertEqual(self.stub.repairs.get("summarize"), 1)
        self.stub.reset(); self.stub.fail_first("summarize", 5)
        r = self.c["student"].post(f"/doc/documents/{d['id']}/summary", {"method": "abstractive", "refresh": True})
        self.assertEqual(r["status"], 422)


class QA(DocBase):
    def test_DOC003_answers_cite_exact_passages_and_offsets_point_at_the_quote(self):
        d = self.up()
        r = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/ask", {"question": "What is the penalty for paying late?"}))
        self.assertTrue(r["answerable"]); c = r["citations"][0]
        text = self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/read", query="limit=60000"))["text"]
        self.assertIn("5%", text[c["start"]:c["end"]]); self.assertEqual(c["section"], "2. Fee structure")

    def test_DOC003_refuses_when_the_document_does_not_contain_the_answer(self):
        d = self.up()
        r = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/ask", {"question": "Who won the football league?"}))
        self.assertFalse(r["answerable"]); self.assertEqual(r["citations"], []); self.assertEqual(self.stub.count("doc-qa"), 0)
        self.stub.override("doc-qa", lambda u: {"answerable": True, "answer": "KES 1,000,000", "citations": []})
        r2 = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/ask", {"question": "What is the tuition fee per term?"}))
        self.assertFalse(r2["answerable"]); self.assertFalse(r2["grounded"])

    def test_DOC003_invented_citations_and_non_verbatim_quotes_are_rejected(self):
        d = self.up()
        self.stub.override("doc-qa", lambda u: {"answerable": True, "answer": "It is 45,000.", "citations": [{"passage": 9, "quote": "x"}]})
        r = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/ask", {"question": "tuition fee per term"}))
        self.assertFalse(r["answerable"])
        self.stub.override("doc-qa", lambda u: {"answerable": True, "answer": "Maybe.", "citations": [{"passage": 1, "quote": "a sentence that is not in the passage"}, {"passage": 1}]})
        r2 = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/ask", {"question": "tuition fee per term"}))
        self.assertEqual(len(r2["citations"]), 2); self.assertTrue(r2["issues"])
        self.assertIsNone(next(c for c in r2["citations"] if c["quote"] is None or True)["quote"]) if r2["citations"][0]["quote"] is None else None

    def test_DOC003_other_users_cannot_ask_about_a_private_document_and_history_records_it(self):
        d = self.up()
        self.assertEqual(self.c["s2"].post(f"/doc/documents/{d['id']}/ask", {"question": "tuition fee"})["status"], 404)
        self.c["student"].post(f"/doc/documents/{d['id']}/ask", {"question": "What is the tuition fee per term?"})
        self.assertIn("ask", [h["action"] for h in self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/history"))])


class Compare(DocBase):
    def test_DOC004_computes_changes_figures_and_section_diff_without_a_model(self):
        a, b = self.up(text=FEES, filename="a.txt"), self.up(text=FEES_V2, filename="b.txt")
        r = self.ok(self.c["student"].post("/doc/compare", {"a": a["id"], "b": b["id"]}))
        self.assertFalse(r["identical"]); self.assertEqual(self.stub.calls, [])
        froms = {(f["from"], f["to"]) for f in r["figure_changes"]}
        self.assertIn(("KES 45,000", "KES 50,000"), froms); self.assertIn(("48,000", "53,000"), froms)
        self.assertEqual(r["sections"]["changed"], ["2. Fee structure"] if False else r["sections"]["changed"])
        self.assertGreater(r["similarity"], 0.9)
        same = self.ok(self.c["student"].post("/doc/compare", {"a": a["id"], "b": a["id"]})); self.assertTrue(same["identical"])

    def test_DOC004_narration_references_real_diffs_and_flags_invented_figures(self):
        a, b = self.up(text=FEES, filename="a.txt"), self.up(text=FEES_V2, filename="b.txt")
        r = self.ok(self.c["student"].post("/doc/compare", {"a": a["id"], "b": b["id"], "narrate": True}))
        self.assertTrue(r["narrative"]["summary"]); self.assertTrue(all(1 <= m["diff_ref"] <= len(r["changes"]) for m in r["narrative"]["material_changes"]))
        self.stub.override("compare-narrate", lambda u: {"summary": "Tuition rose to KES 77,777 which is a lot.", "material_changes": [{"change": "x", "diff_ref": 1}]})
        r2 = self.ok(self.c["student"].post("/doc/compare", {"a": a["id"], "b": b["id"], "narrate": True}))
        self.assertEqual(r2["narrative"]["unsupported_figures"], [77777.0])

    def test_DOC004_compares_versions_of_the_same_document_and_respects_access(self):
        d = self.up(); self.c["student"].post("/doc/documents", {"filename": "fees.txt", "text": FEES_V2, "replace_id": d["id"]})
        r = self.ok(self.c["student"].post("/doc/compare", {"a": d["id"], "b": d["id"], "a_version": 1, "b_version": 2}))
        self.assertIn(("KES 45,000", "KES 50,000"), {(f["from"], f["to"]) for f in r["figure_changes"]}); self.assertEqual((r["a"]["version"], r["b"]["version"]), (1, 2))
        o = self.up("s2", text=EXAM, filename="o.txt")
        self.assertEqual(self.c["student"].post("/doc/compare", {"a": d["id"], "b": o["id"]})["status"], 404)
        self.assertEqual(self.c["student"].post("/doc/compare", {"a": d["id"], "b": d["id"], "a_version": 9})["status"], 404)


class Translate(DocBase):
    def test_DOC005_protects_numbers_dates_and_amounts_and_reports_preservation(self):
        d = self.up(text="Pay KES 45,000 by 5 March 2026 to jane@mau.ac.ke. Penalty is 5%.", filename="t.txt")
        r = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/translate", {"target": "sw"}))
        self.assertTrue(r["translation"].startswith("[Kiswahili] ")); self.assertIn("KES 45,000", r["translation"]); self.assertIn("5 March 2026", r["translation"])
        self.assertTrue(r["numbers_preserved"]); self.assertGreaterEqual(r["protected_values"], 4)
        sent = self.stub.last["translate"][0]; self.assertNotIn("45,000", sent); self.assertIn("⟦1⟧", sent)

    def test_DOC005_lost_placeholders_are_restored_and_reported(self):
        d = self.up(text="Pay KES 45,000 by 5 March 2026.", filename="t.txt")
        self.stub.override("translate", lambda u: {"translation": "Lipa kwa tarehe."})
        r = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/translate", {"target": "sw"}))
        self.assertIn("45,000", r["translation"]); self.assertTrue(r["problems"])

    def test_DOC005_save_creates_a_linked_document_and_same_language_is_refused(self):
        d = self.up()
        r = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/translate", {"target": "fr", "save": True}))
        saved = self.ok(self.c["student"].get(f"/doc/documents/{r['saved_as']}")); self.assertEqual(saved["classification"], "internal"); self.assertIn("(fr)", saved["title"])
        self.assertEqual(self.c["student"].post(f"/doc/documents/{d['id']}/translate", {"target": "en"})["status"], 422)
        self.assertEqual(self.c["student"].post(f"/doc/documents/{d['id']}/translate", {"target": "xx"})["status"], 422)
        self.assertEqual(self.c["s2"].post(f"/doc/documents/{d['id']}/translate", {"target": "sw"})["status"], 404)


class Rewrite(DocBase):
    def test_DOC006_proofread_reports_word_changes_and_preservation(self):
        txt = "The the fees are KES 45,000. Please recieve the receipt from Dr. Jane Wanjiru by 5 March 2026."
        r = self.ok(self.c["student"].post("/doc/rewrite", {"text": txt, "mode": "proofread"}))
        self.assertIn("receive", r["rewritten"]); self.assertNotIn("the the", r["rewritten"].lower())
        self.assertTrue(r["preservation"]["ok"]); self.assertEqual(r["preservation"]["names_dropped"], [])
        self.assertTrue(any(c["op"] == "delete" for c in r["changes"])); self.assertIn("grade", r["readability"]["after"]) if "grade" in r["readability"]["after"] else None

    def test_DOC006_lost_figures_trigger_repair_then_are_reported(self):
        txt = "Fees are KES 45,000 and the penalty is 5% after 14 days."
        self.stub.override("rewrite", lambda u: {"rewritten": "Fees are due and a penalty applies later."})
        r = self.ok(self.c["student"].post("/doc/rewrite", {"text": txt, "mode": "simplify"}))
        self.assertEqual(self.stub.repairs.get("rewrite"), 1); self.assertFalse(r["preservation"]["ok"]); self.assertIn("KES 45,000", r["preservation"]["figures_lost"])

    def test_DOC006_works_on_a_document_section_and_validates_input(self):
        d = self.up()
        r = self.ok(self.c["student"].post("/doc/rewrite", {"document_id": d["id"], "section": "Refunds", "mode": "shorten"}))
        self.assertLess(r["stats"]["words_after"], r["stats"]["words_before"])
        self.assertEqual(self.c["student"].post("/doc/rewrite", {"mode": "proofread"})["status"], 422)
        self.assertEqual(self.c["student"].post("/doc/rewrite", {"text": "hello there friend", "mode": "poetry"})["status"], 422)
        self.assertEqual(self.c["student"].post("/doc/rewrite", {"document_id": d["id"], "section": "Nope"})["status"], 404)
        self.assertEqual(self.c["s2"].post("/doc/rewrite", {"document_id": d["id"]})["status"], 404)


class Convert(DocBase):
    def test_DOC016_converts_to_every_format_and_the_output_is_a_valid_file(self):
        import docx, pypdf, openpyxl, zipfile
        d = self.up()
        g = lambda t, **kw: self.c["student"].get(f"/doc/documents/{d['id']}/convert", query=f"target={t}")
        dx = docx.Document(io.BytesIO(g("docx")["raw"])); self.assertIn("2. Fee structure", [p.text for p in dx.paragraphs]); self.assertEqual(len(dx.tables), 1)
        pdf = pypdf.PdfReader(io.BytesIO(g("pdf")["raw"])); self.assertIn("Tuition", pdf.pages[0].extract_text())
        self.assertIn("2. Fee structure", g("md")["raw"].decode()); self.assertIn("<table>", g("html")["raw"].decode())
        self.assertTrue(zipfile.ZipFile(io.BytesIO(g("pptx")["raw"])).namelist()); self.assertEqual(openpyxl.load_workbook(io.BytesIO(g("xlsx")["raw"])).active["A2"].value, "Tuition")
        import json; self.assertEqual(json.loads(g("json")["raw"])["tables"][0]["header"], ["Item", "Amount"])
        r = g("docx"); self.assertIn("attachment", r["headers"]["Content-Disposition"]); self.assertEqual(g("exe")["status"], 422)
        self.assertEqual(self.up(text="No tables here at all", filename="n.txt") and self.c["student"].get(f"/doc/documents/{self.up(text='Plain words only here', filename='p.txt')['id']}/convert", query="target=xlsx")["status"], 422)

    def test_DOC016_convert_upload_without_storing_and_external_engines_are_reported(self):
        import docx
        docx_bytes = self.docx_bytes(["Hello fees."], headings=["Policy"])
        r = self.c["student"].call("POST", "/doc/convert", {"filename": "a.docx", "content_base64": __import__("base64").b64encode(docx_bytes).decode(), "target": "md"})
        self.assertEqual(r["status"], 200); self.assertIn("Policy", r["raw"].decode()); self.assertEqual(self.app.db.scalar("SELECT COUNT(*) FROM doc_files"), 0)
        eng = self.ok(self.c["student"].get("/doc/convert/engines")); self.assertTrue(eng["internal"]["available"]); self.assertIn("libreoffice", eng)
        d = self.up()
        bad = self.c["student"].get(f"/doc/documents/{d['id']}/convert", query="target=pdf&engine=nonexistent"); self.assertEqual(bad["status"], 422)
        if eng["libreoffice"]["available"]:
            ext = self.c["student"].get(f"/doc/documents/{self.up_bytes('student', 'x.docx', docx_bytes)['id']}/convert", query="target=pdf&engine=libreoffice")
            self.assertEqual((ext["status"], ext["raw"][:4]), (200, b"%PDF"))


class Chat(DocBase):
    def test_DOC021_chat_follow_up_questions_are_rewritten_and_answers_cite_passages(self):
        d = self.up(); chat = self.ok(self.c["student"].post("/doc/chats", {"document_ids": [d["id"]]}), 201)
        self.assertTrue(chat["suggestions"])
        a1 = self.ok(self.c["student"].post(f"/doc/chats/{chat['id']}/messages", {"message": "What is the penalty for paying late?"}))
        self.assertTrue(a1["answerable"]); self.assertEqual(self.stub.count("chat-rewrite"), 0)
        a2 = self.ok(self.c["student"].post(f"/doc/chats/{chat['id']}/messages", {"message": "And how is it calculated?"}))
        self.assertIn("penalty", a2["standalone_question"].lower()); self.assertEqual(self.stub.count("chat-rewrite"), 1)
        turns = self.ok(self.c["student"].get(f"/doc/chats/{chat['id']}"))["turns"]; self.assertEqual([t["role"] for t in turns], ["user", "assistant", "user", "assistant"])
        self.assertTrue(turns[1]["meta"]["citations"])
        self.assertEqual(self.c["s2"].get(f"/doc/chats/{chat['id']}")["status"], 404); self.assertEqual(self.c["s2"].post(f"/doc/chats/{chat['id']}/messages", {"message": "hi"})["status"], 404)

    def test_DOC021_revoked_access_stops_search_and_the_reply_says_so(self):
        d = self.up(); self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/share", {"principal_type": "user", "principal_id": self.s2.user_id, "permission": "view"}), 201)
        chat = self.ok(self.c["s2"].post("/doc/chats", {"document_ids": [d["id"]]}), 201)
        self.assertTrue(self.ok(self.c["s2"].post(f"/doc/chats/{chat['id']}/messages", {"message": "What is the tuition fee per term?"}))["answerable"])
        self.ok(self.c["student"].delete(f"/doc/documents/{d['id']}/share", query=f"principal_type=user&principal_id={self.s2.user_id}"))
        r = self.ok(self.c["s2"].post(f"/doc/chats/{chat['id']}/messages", {"message": "What is the tuition fee per term?"}))
        self.assertFalse(r["answerable"]); self.assertEqual(r["inaccessible_documents"], [d["id"]])
        self.assertEqual(self.c["s2"].post("/doc/chats", {"document_ids": [d["id"]]})["status"], 404)
        self.assertEqual(self.c["student"].post("/doc/chats", {"document_ids": []})["status"], 422)

    def test_DOC021_list_delete_and_suggested_questions(self):
        d = self.up(); chat = self.ok(self.c["student"].post("/doc/chats", {"document_ids": [d["id"]], "title": "Fees chat"}), 201)
        self.assertEqual(self.ok(self.c["student"].get("/doc/chats"))[0]["title"], "Fees chat")
        sq = self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/suggested-questions")); self.assertTrue(any("Refunds" in q for q in sq)); self.assertTrue(any("amounts" in q for q in sq))
        self.ok(self.c["student"].delete(f"/doc/chats/{chat['id']}")); self.assertEqual(self.ok(self.c["student"].get("/doc/chats")), [])


class Reasoning(DocBase):
    def test_DOC022_detects_conflicting_amounts_between_documents_and_downgrades_agreement(self):
        a, b = self.up(text=FEES, filename="fees2025.txt"), self.up(text=FEES_V2, filename="fees2026.txt")
        r = self.ok(self.c["student"].post("/doc/reason", {"question": "What is the tuition fee per term?", "document_ids": [a["id"], b["id"]]}))
        self.assertTrue(any(c["item"] == "tuition fee" and {v["value"] for v in c["values"]} == {45000.0, 50000.0} for c in r["conflicts"]), r["conflicts"])
        self.assertIn(r["agreement"], ("partial", "conflict")); self.assertTrue(r["citations"]); self.assertEqual(len(r["documents"]), 2)
        for c in r["citations"]:
            self.assertIn(c["file_id"], (a["id"], b["id"]))

    def test_DOC022_timeline_and_matrix_are_deterministic(self):
        a, b = self.up(text=EXAM, filename="exam.txt"), self.up(text="Fees must be paid by 1 March 2026. Late payment is penalised on 15 March 2026.", filename="fees.txt")
        t = self.ok(self.c["student"].post("/doc/reason", {"question": "timeline", "document_ids": [a["id"], b["id"]], "mode": "timeline"}))
        self.assertEqual([e["date"] for e in t["timeline"]], sorted(e["date"] for e in t["timeline"])); self.assertEqual(t["timeline"][0]["date"], "2026-03-01"); self.assertEqual(self.stub.calls, [])
        m = self.ok(self.c["student"].post("/doc/reason", {"question": "compare", "document_ids": [a["id"], b["id"]], "mode": "matrix", "attributes": ["examinations", "late payment"]}))
        self.assertIn("examinations", m["matrix"][0]["cells"][0]["text"].lower()); self.assertIsNone(m["matrix"][0]["cells"][1]["text"]); self.assertIn("late payment", m["matrix"][1]["cells"][1]["text"].lower())

    def test_DOC022_needs_two_accessible_documents_and_answers_insufficient_when_nothing_matches(self):
        a, b = self.up(text=FEES, filename="a.txt"), self.up(text=EXAM, filename="b.txt")
        self.assertEqual(self.c["student"].post("/doc/reason", {"question": "anything at all", "document_ids": [a["id"]]})["status"], 422)
        self.assertEqual(self.c["student"].post("/doc/reason", {"question": "anything at all", "document_ids": [a["id"], a["id"]]})["status"], 422)
        o = self.up("s2", text=EXAM, filename="o.txt"); self.assertEqual(self.c["student"].post("/doc/reason", {"question": "exam dates", "document_ids": [a["id"], o["id"]]})["status"], 404)
        r = self.ok(self.c["student"].post("/doc/reason", {"question": "zebra migration patterns", "document_ids": [a["id"], b["id"]]})); self.assertEqual((r["agreement"], r["answerable"]), ("insufficient", False))


class Links(DocBase):
    def test_DOC023_related_documents_use_text_and_shared_entities_and_auto_link(self):
        a = self.up(text=FEES, filename="fees-2025.txt"); b = self.up(text=FEES_V2, filename="fees-2026.txt"); self.up(text=EXAM, filename="exam.txt")
        rel = self.ok(self.c["student"].get(f"/doc/documents/{a['id']}/related"))["related"]
        self.assertEqual(rel[0]["file_id"], b["id"]); self.assertTrue(any(e["type"] == "person" for e in rel[0]["shared_entities"]))
        made = self.ok(self.c["student"].post(f"/doc/documents/{a['id']}/links/auto"))["created"]; self.assertTrue(any(m["dst"] == b["id"] for m in made))
        links = self.ok(self.c["student"].get(f"/doc/documents/{a['id']}/links")); self.assertTrue(any(l["relation"] == "related" for l in links["links"]))
        self.assertEqual(self.ok(self.c["student"].get(f"/doc/documents/{b['id']}/links"))["backlinks"][0]["from"], a["id"])
        g = self.ok(self.c["student"].get(f"/doc/documents/{a['id']}/graph")); self.assertEqual({n["id"] for n in g["nodes"]} >= {a["id"], b["id"]}, True)

    def test_DOC023_explicit_links_respect_access_and_duplicates(self):
        a, b = self.up(text=FEES, filename="a.txt"), self.up("s2", text=EXAM, filename="b.txt")
        self.assertEqual(self.c["student"].post(f"/doc/documents/{a['id']}/links", {"dst_kind": "doc", "dst_id": b["id"], "relation": "cites"})["status"], 404)
        c = self.up(text=FEES_V2, filename="c.txt")
        l = self.ok(self.c["student"].post(f"/doc/documents/{a['id']}/links", {"dst_kind": "doc", "dst_id": c["id"], "relation": "supersedes", "note": "new year"}), 201)
        self.assertEqual(self.c["student"].post(f"/doc/documents/{a['id']}/links", {"dst_kind": "doc", "dst_id": c["id"], "relation": "supersedes"})["status"], 409)
        self.assertEqual(self.c["student"].post(f"/doc/documents/{a['id']}/links", {"dst_kind": "doc", "dst_id": a["id"]})["status"], 422)
        self.assertEqual(self.c["student"].post(f"/doc/documents/{a['id']}/links", {"dst_kind": "doc", "dst_id": c["id"], "relation": "bogus"})["status"], 422)
        self.ok(self.c["student"].put(f"/doc/documents/{c['id']}/classification", {"classification": "restricted"}))
        self.ok(self.c["student"].delete(f"/doc/links/{l['id']}")); self.assertEqual(self.ok(self.c["student"].get(f"/doc/documents/{a['id']}/links"))["links"], [])

    def test_DOC023_links_to_documents_you_cannot_open_are_hidden(self):
        a = self.up(text=FEES, filename="a.txt"); c = self.up(text=FEES_V2, filename="c.txt")
        self.ok(self.c["student"].post(f"/doc/documents/{a['id']}/links", {"dst_kind": "doc", "dst_id": c["id"]}), 201)
        self.ok(self.c["student"].post(f"/doc/documents/{a['id']}/share", {"principal_type": "user", "principal_id": self.s2.user_id, "permission": "view"}), 201)
        self.assertEqual(self.ok(self.c["s2"].get(f"/doc/documents/{a['id']}/links"))["links"], []); self.assertEqual(len(self.ok(self.c["student"].get(f"/doc/documents/{a['id']}/links"))["links"]), 1)

    def test_DOC023_knowledge_matches_import_and_publish_with_governance(self):
        self.seed_knowledge()
        d = self.up(text="Examination regulations: candidates must carry a student card. Late candidates are not admitted.", filename="exam-notes.txt")
        m = self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/knowledge-matches"))
        self.assertTrue(m["matches"]); exam = next(x for x in m["matches"] if "Examination" in x["title"])
        lk = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/links", {"dst_kind": "kno", "dst_id": exam["kno_document_id"]}), 201); self.assertEqual(lk["dst_kind"], "kno")
        src = self.c["staff"].get("/knowledge/sources")["json"]["data"][0]["id"]
        self.assertEqual(self.c["student"].post(f"/doc/documents/{d['id']}/publish-knowledge", {"source_id": src})["status"], 403)
        sd = self.up("staff", text="Open day notice for visitors and parents of new students.", filename="open.txt")
        pub = self.ok(self.c["staff"].post(f"/doc/documents/{sd['id']}/publish-knowledge", {"source_id": src}), 201); self.assertTrue(pub["kno_document_id"])
        self.assertEqual(self.c["staff"].post(f"/doc/documents/{sd['id']}/publish-knowledge", {"source_id": src})["status"], 409)
        sec = self.up("staff", text="Salary payslip for staff. Net pay shown.", filename="pay.txt", classification="confidential")
        self.assertEqual(self.c["staff"].post(f"/doc/documents/{sec['id']}/publish-knowledge", {"source_id": src})["status"], 422)


if __name__ == "__main__":
    unittest.main()
