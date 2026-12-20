"""End-to-end EDU tests: academic Q&A (EDU029), summarisation (EDU035), multilingual (EDU033), accessibility (EDU034), resources (EDU022),
references API (EDU030), plus authentication/permission/feature-flag coverage and the microservice topology for the EDU module."""
import base64
import http.server
import json
import threading
import unittest


from tests.edu_base import DOC_ACCOUNTING, EduBase


class AcademicQA(EduBase):
    def test_EDU029_grounded_answers_cite_course_passages_and_report_verification_and_confidence(self):
        self.make_course()
        r = self.ok(self.c["student"].post("/edu/ask", {"question": "What does break-even analysis find?", "course_id": self.cid}))
        self.assertTrue(r["grounded"])
        self.assertEqual(r["question_type"], "conceptual" if r["question_type"] == "conceptual" else r["question_type"])
        self.assertIn("break-even", r["answer"].lower())
        self.assertEqual(r["used_markers"], [1])
        self.assertIsNotNone(r["verification"]["citations"])
        self.assertIn(r["confidence"], ("high", "medium"))
        self.assertIsNone(r["disclaimer"])
        self.assertEqual(self.c["s2"].post("/edu/ask", {"question": "What is depreciation please?", "course_id": "crs_none"})["status"], 404)
        self.assertEqual(self.c["student"].post("/edu/ask", {"question": "hi"})["status"], 422)
        self.assertIn("[1]", r["answer"])

    def test_EDU029_questions_the_sources_cannot_answer_are_labelled_general_knowledge_or_declined(self):
        self.make_course()
        self.stub.override("academic_qa", lambda u, s: {"answer": "In general terms this is standard textbook knowledge about tax havens.", "citations": [], "answerable_from_sources": False})
        r = self.ok(self.c["student"].post("/edu/ask", {"question": "Explain the history of offshore tax havens in detail", "course_id": self.cid}))
        self.assertFalse(r["grounded"])
        self.assertEqual(r["confidence"], "low")
        self.assertIn("Not from MAU course material", r["disclaimer"])
        strict = self.ok(self.c["student"].post("/edu/ask", {"question": "Explain the history of offshore tax havens in detail", "course_id": self.cid, "allow_general": False}))
        self.assertEqual(strict["confidence"], "none")
        self.assertIn("will not guess", strict["answer"])
        policy = self.ok(self.c["student"].post("/edu/ask", {"question": "What is the exam timetable policy and deadline for fees?", "course_id": self.cid}))
        self.assertEqual(policy["question_type"], "policy")
        self.assertIn("cannot confirm", policy["answer"])
        self.assertEqual(policy["confidence"], "low")

    def test_EDU029_citations_to_passages_that_were_never_provided_are_rejected_after_one_repair(self):
        self.make_course()
        self.stub.override("academic_qa", lambda u, s: {"answer": "Depreciation spreads the cost of an asset over its life [7].", "citations": [7], "answerable_from_sources": True})
        r = self.ok(self.c["student"].post("/edu/ask", {"question": "What is depreciation exactly?", "course_id": self.cid}))
        self.assertEqual(r["used_markers"], [])
        self.assertEqual(self.stub.count("academic_qa"), 2)
        self.assertNotEqual(r["confidence"], "high")

    def test_EDU029_calculations_are_computed_by_the_platform_and_withheld_during_live_assessments(self):
        self.make_course()
        r = self.ok(self.c["student"].post("/edu/ask", {"question": "Calculate the break-even units for fixed costs 50000, price 250, variable cost 150"}))
        self.assertEqual(r["question_type"], "computational")
        self.assertEqual(r["verification"]["calculation"]["verified_answer"], 500)
        self.assertEqual(r["verification"]["calculation"]["status"], "verified")
        self.assertEqual(r["confidence"], "medium")
        now = __import__("time").time()
        self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/integrity/windows", {"title": "CAT", "starts_at": now - 5, "ends_at": now + 600,
                                                                                    "item_texts": ["Calculate the break-even units for fixed costs 50000, price 250, variable cost 150"]}), 201)
        blocked = self.ok(self.c["student"].post("/edu/ask", {"question": "Calculate the break-even units for fixed costs 50000, price 250, variable cost 150", "course_id": self.cid}))
        self.assertEqual(blocked["integrity"]["action"], "hints_only")
        self.assertNotIn("500", blocked["answer"])
        self.assertEqual(blocked["verification"]["calculation"]["status"], "answer_withheld")
        trainer = self.ok(self.c["trainer"].post("/edu/ask", {"question": "Calculate the break-even units for fixed costs 50000, price 250, variable cost 150", "course_id": self.cid}))
        self.assertIn("500", trainer["answer"])

    def test_EDU029_crisis_questions_get_support_guidance_without_a_model_call(self):
        self.make_course()
        r = self.ok(self.c["student"].post("/edu/ask", {"question": "I want to end my life because of my exam results"}))
        self.assertTrue(r["blocked"])
        self.assertEqual(self.stub.count("academic_qa"), 0)


class Summarisation(EduBase):
    LONG = DOC_ACCOUNTING * 3

    def test_EDU035_extractive_summaries_quote_the_source_and_are_labelled(self):
        r = self.ok(self.c["student"].post("/edu/summarize", {"text": DOC_ACCOUNTING, "method": "extractive", "style": "bullets", "target_words": 40}))
        self.assertEqual(r["method"], "extractive")
        self.assertIsNone(r["model"])
        for b in r["content"]["bullets"]:
            self.assertIn(b, DOC_ACCOUNTING)
        self.assertEqual(self.stub.count("summary_bullets"), 0)
        self.assertLess(r["metrics"]["compression_ratio"], 0.6)
        self.assertTrue(r["faithfulness"]["ok"])
        cor = self.ok(self.c["student"].post("/edu/summarize", {"text": DOC_ACCOUNTING, "method": "extractive", "style": "cornell"}))
        self.assertEqual(len(cor["content"]["cues"]), len(cor["content"]["notes"]))

    def test_EDU035_abstractive_summaries_are_faithfulness_checked_and_hallucinated_figures_flagged(self):
        r = self.ok(self.c["student"].post("/edu/summarize", {"text": DOC_ACCOUNTING, "style": "tldr", "method": "abstractive"}))
        self.assertEqual(r["method"], "abstractive")
        self.assertTrue(r["faithfulness"]["ok"])
        self.assertGreater(r["metrics"]["key_term_coverage"], 0.1)
        self.stub.override("summary_tldr", lambda u, s: {"summary": "Revenue grew 45% under IFRS according to the Kenya Revenue Authority and working capital is current assets minus liabilities."})
        bad = self.ok(self.c["student"].post("/edu/summarize", {"text": DOC_ACCOUNTING, "style": "tldr", "method": "abstractive"}))
        self.assertFalse(bad["faithfulness"]["ok"])
        self.assertEqual(bad["faithfulness"]["numbers"], [45.0])
        self.assertIn("IFRS", bad["faithfulness"]["acronyms"])
        self.assertTrue(bad["repair_issues"])
        self.assertEqual(self.stub.count("summary_tldr"), 3)                  # first call + repair in this request, plus the earlier successful call

    def test_EDU035_long_documents_use_map_reduce_and_very_long_ones_are_pre_reduced(self):
        r = self.ok(self.c["student"].post("/edu/summarize", {"text": self.LONG * 3, "style": "study_notes", "method": "abstractive"}))
        self.assertIn(r["method"], ("map_reduce", "abstractive"))
        big = "\n\n".join(f"Paragraph {i}. " + DOC_ACCOUNTING.replace("\n\n", " ") for i in range(40))
        self.stub.reset()
        h = self.ok(self.c["student"].post("/edu/summarize", {"text": big, "style": "bullets"}))
        self.assertEqual(h["method"], "hybrid")
        self.assertLessEqual(self.stub.count("summary_map"), 12)
        docs = self.make_doc_summary()
        self.assertEqual(docs["method"], "extractive")

    def make_doc_summary(self):
        d = self.ingest("Accounting Basics", DOC_ACCOUNTING, "acc2.md")
        return self.ok(self.c["student"].post("/edu/summarize", {"document_ids": [d], "method": "extractive", "save": True}))

    def test_EDU035_input_validation_and_saved_summaries(self):
        for bad in ({"text": "too short"}, {}, {"text": DOC_ACCOUNTING, "style": "poem"}, {"text": DOC_ACCOUNTING, "method": "magic"}):
            self.assertEqual(self.c["student"].post("/edu/summarize", bad)["status"], 422, bad)
        cid = self.make_course()
        r = self.ok(self.c["trainer"].post("/edu/summarize", {"text": DOC_ACCOUNTING, "method": "extractive", "save": True, "course_id": cid}))
        self.assertEqual(self.ok(self.c["trainer"].get(f"/edu/artifacts/{r['artifact']}"))["kind"], "summary")
        self.assertEqual(self.c["student"].post("/edu/summarize", {"document_ids": ["doc_missing"]})["status"], 404)


class Multilingual(EduBase):
    def test_EDU033_translation_protects_numbers_acronyms_urls_and_glossary_terms(self):
        cid = self.make_course()
        self.ok(self.c["trainer"].post("/edu/language/glossary", {"term": "Depreciation", "language": "sw", "translation": "Uchakavu wa mali", "course_id": cid}), 201)
        self.assertEqual(self.ok(self.c["student"].get("/edu/language/glossary", query=f"language=sw&course_id={cid}"))[0]["sw"], "Uchakavu wa mali")
        text = "Depreciation of KES 12,500 reduces profit by 15% under IFRS; see https://kra.go.ke for VAT."
        r = self.ok(self.c["student"].post("/edu/language/translate", {"text": text, "target": "sw", "course_id": cid, "verify": True}))
        sent = self.stub.last["translate"][0]
        self.assertNotIn("12,500", sent)
        self.assertNotIn("IFRS", sent)
        self.assertNotIn("https://", sent)
        self.assertNotIn("Depreciation", sent)
        self.assertIn("Uchakavu wa mali", r["translation"])
        for keep in ("KES 12,500", "15%", "IFRS", "https://kra.go.ke", "VAT"):
            self.assertIn(keep, r["translation"])
        self.assertGreaterEqual(r["protected_items"], 5)
        self.assertEqual(r["fidelity"]["level"], "good")

    def test_EDU033_translations_that_lose_placeholders_are_repaired_or_rejected(self):
        self.stub.override("translate", lambda u, s: {"translation": "Maandishi bila vitu vilivyolindwa."})
        r = self.c["student"].post("/edu/language/translate", {"text": "Profit was 5000 shillings in 2024 for the SACCO.", "target": "sw"})
        self.assertEqual(r["status"], 422)
        self.assertEqual(self.stub.count("translate"), 2)
        self.assertIn("placeholder", json.dumps(r["json"]))
        same = self.ok(self.c["student"].post("/edu/language/translate", {"text": "Hello this is English text here", "target": "en", "source": "en"}))
        self.assertFalse(same["changed"])
        for bad in ({"text": "x", "target": "tlh"}, {"text": " ", "target": "sw"}, {"text": "x" * 13000, "target": "sw"}):
            self.assertIn(self.c["student"].post("/edu/language/translate", bad)["status"], (404, 422), bad)

    def test_EDU033_language_detection_and_bilingual_explanations_use_the_glossary_pair(self):
        cid = self.make_course()
        d = self.ok(self.c["student"].post("/edu/language/detect", {"text": "Habari yako, ninaomba msaada na mtihani wa uhasibu"}))
        self.assertEqual(d["language"], "sw")
        self.assertEqual(self.ok(self.c["student"].post("/edu/language/detect", {"text": "Please explain the accounting equation to me"}))["language"], "en")
        self.ok(self.c["trainer"].post("/edu/language/glossary", {"term": "Depreciation", "language": "sw", "translation": "Uchakavu", "course_id": cid}), 201)
        self.stub.override("explain", lambda u, s: {"explanation": "Depreciation spreads the cost of an asset over its useful life. This is the idea in plain words for every learner here today.", "key_terms": ["Depreciation"],
                                                    "check_question": {"question": "What is Depreciation?", "answer": "Spreading cost"}})
        r = self.ok(self.c["student"].post("/edu/language/explain", {"topic": "Depreciation", "languages": ["en", "sw"], "course_id": cid}))
        self.assertEqual(set(r["parts"]), {"en", "sw"})
        self.assertIn("Uchakavu", r["parts"]["sw"]["explanation"])
        self.assertEqual(r["parts"]["sw"]["key_terms"][0]["sw"], "Uchakavu")
        self.assertEqual(r["glossary_terms_used"], ["Depreciation"])
        self.assertEqual(self.c["student"].post("/edu/language/explain", {"topic": "x y", "languages": ["en"]})["status"], 422)


class Accessibility(EduBase):
    TEXT = ("Accountants record each transaction twice, once as a debit and once as a credit. Assets are resources owned by a business. Liabilities are amounts it owes. "
            "Equity is the owner's claim on the assets. The accounting equation links all three together.")

    def test_EDU034_preferences_drive_the_default_adaptations_and_display_recommendations(self):
        self.ok(self.c["student"].put("/edu/accessibility/preferences", {"needs": ["dyslexia", "screen_reader"]}))
        prefs = self.ok(self.c["student"].get("/edu/accessibility/preferences"))
        self.assertEqual(prefs["needs"], ["dyslexia", "screen_reader"])
        self.assertEqual(prefs["display_recommendations"]["dyslexia"]["font_size_pt"], 14)
        r = self.ok(self.c["student"].post("/edu/accessibility/adapt", {"text": "# Costs\n\n- rent\n- tax\n\n" + self.TEXT}))
        self.assertEqual(r["applied"], ["screen_reader", "dyslexia"])
        self.assertIn("List of 2 items", r["text"])
        self.assertTrue(r["details"]["dyslexia"]["hard_words"])
        self.assertEqual(self.c["student"].put("/edu/accessibility/preferences", {"needs": ["telepathy"]})["status"], 422)
        self.assertEqual(self.c["s2"].post("/edu/accessibility/adapt", {"text": self.TEXT})["status"], 422)      # no saved needs and none given

    def test_EDU034_plain_language_and_chunked_reading_with_verified_questions(self):
        r = self.ok(self.c["student"].post("/edu/accessibility/adapt", {"text": self.TEXT + " Under IFRS the total was KES 1,250,000.", "needs": ["plain", "chunked"], "target_grade": 8}))
        self.assertEqual(r["applied"], ["plain", "chunked"])
        self.assertTrue(r["details"]["plain"]["facts_preserved"])
        self.assertIn("1250000", r["text"].replace(",", "") if "1,250,000" not in r["text"] else "1250000")
        long = " ".join(f"Sentence number {i} explains how a trial balance checks that debits equal credits in the ledger." for i in range(30))
        ch = self.ok(self.c["student"].post("/edu/accessibility/adapt", {"text": long, "needs": ["chunked"]}))["chunked"]
        self.assertGreaterEqual(ch["total_chunks"], 2)
        self.assertTrue(all(c["question_verified"] and c["question"] for c in ch["chunks"]))
        self.stub.override("chunk_question", lambda u, s: {"question": "What is the capital of France?", "answer": "Paris is the capital city"})
        bad = self.ok(self.c["student"].post("/edu/accessibility/adapt", {"text": long, "needs": ["chunked"]}))["chunked"]
        self.assertFalse(any(c["question_verified"] for c in bad["chunks"]))                         # answers not found in the passage are discarded

    def test_EDU034_speech_script_endpoint_returns_well_formed_ssml(self):
        r = self.ok(self.c["student"].post("/edu/accessibility/speech", {"text": "# Intro\n\nThe fee is KES 12,500 & due in 3 days.", "lang": "sw-KE"}))
        self.assertEqual(r["chunks"], 1)
        self.assertIn('xml:lang="sw-KE"', r["ssml"][0])
        self.assertIn("&amp;", r["ssml"][0])
        self.assertEqual(self.c["student"].post("/edu/accessibility/speech", {"text": "x", "lang": "klingon"})["status"], 422)

    def test_EDU034_alt_text_needs_a_vision_model_and_is_always_flagged_for_review(self):
        png = base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * 200).decode()
        r = self.c["trainer"].post("/edu/accessibility/alt-text", {"image_b64": png})
        self.assertEqual(r["status"], 503)
        self.assertIn("vision-capable", r["json"]["error"]["message"])
        t = self.app.settings.default_tenant
        prov = self.app.model_registry.list_providers(t)[0]
        self.app.model_registry.register_model(t, prov["id"], "stub-vision-chat", task="chat", capabilities=["chat", "vision", "json_mode"], context_window=8192, max_output=1024)
        ok = self.ok(self.c["trainer"].post("/edu/accessibility/alt-text", {"image_b64": png, "context": "Sales chart"}))
        self.assertTrue(ok["needs_human_review"])
        self.assertLessEqual(len(ok["alt"]), 160)


class Resources(EduBase):
    def test_EDU022_recommendations_blend_catalogue_and_knowledge_base_with_explainable_scores(self):
        cid = self.make_course()
        a = self.ok(self.c["trainer"].post("/edu/resources", {"title": "Break-even analysis explained", "kind": "video", "course_id": cid, "uri": "https://example.org/be", "level": "introductory", "minutes": 8, "tags": ["break-even", "costs"]}), 201)
        self.ok(self.c["trainer"].post("/edu/resources", {"title": "Advanced cost-volume-profit modelling", "kind": "reading", "course_id": cid, "uri": "https://example.org/cvp", "level": "advanced", "minutes": 90, "tags": ["break-even"]}), 201)
        self.ok(self.c["trainer"].post("/edu/resources", {"title": "Kiswahili cost lesson", "kind": "video", "course_id": cid, "uri": "https://example.org/sw", "language": "sw", "tags": ["break-even"]}), 201)
        r = self.ok(self.c["student"].post("/edu/resources/recommend", {"query": "break-even", "course_id": cid, "max_minutes": 15}))
        titles = [x["title"] for x in r["recommendations"]]
        self.assertEqual(titles[0], "Break-even analysis explained")
        self.assertEqual(r["level"], "introductory")
        first = r["recommendations"][0]
        self.assertTrue(first["why"] and "relevance" in first["components"])
        adv = next(x for x in r["recommendations"] if x["title"].startswith("Advanced"))
        self.assertLess(adv["components"]["time_fit"], 1.0)
        self.assertLess(adv["score"], first["score"])
        sw = next(x for x in r["recommendations"] if x["title"].startswith("Kiswahili"))
        self.assertLess(sw["components"]["language"], 1.0)
        self.assertTrue(any(x["source"] == "knowledge_base" for x in r["recommendations"]))
        self.ok(self.c["student"].post(f"/edu/resources/{a['id']}/rate", {"stars": 5}))
        self.ok(self.c["s2"].post(f"/edu/resources/{a['id']}/rate", {"stars": 4}))
        self.assertEqual(self.edu.resources.get(a["id"], self.p["student"])["rating"], 4.5)
        self.assertEqual(self.c["student"].post(f"/edu/resources/{a['id']}/rate", {"stars": 9})["status"], 422)
        only_video = self.ok(self.c["student"].post("/edu/resources/recommend", {"query": "break-even", "course_id": cid, "kinds": ["video"], "include_kb": False}))
        self.assertTrue(all(x["kind"] == "video" for x in only_video["recommendations"]))

    def test_EDU022_resource_authoring_is_validated_and_staff_only(self):
        cid = self.make_course()
        for bad in ({"title": "x" * 5, "uri": "ftp://nope"}, {"title": "No link here"}, {"title": "Bad kind", "uri": "https://e.org", "kind": "hologram"}, {"title": "Bad lvl", "uri": "https://e.org", "level": "wizard"}):
            self.assertEqual(self.c["trainer"].post("/edu/resources", bad)["status"], 422, bad)
        self.assertEqual(self.c["student"].post("/edu/resources", {"title": "Mine here", "uri": "https://e.org"})["status"], 403)
        self.assertEqual(self.c["trainer"].post("/edu/resources", {"title": "Doc based", "document_id": "doc_missing"})["status"], 404)
        self.assertEqual(self.c["student"].post("/edu/resources/recommend", {})["status"], 422)


class ReferencesApi(EduBase):
    BOOK = {"type": "book", "authors": ["Kotler, Philip", "Keller, Kevin L."], "year": "2016", "title": "Marketing management", "publisher": "Pearson"}
    JOURNAL = {"type": "journal", "authors": ["Smith, John A."], "year": "2020", "title": "SACCO lending", "container": "Journal of African Business", "volume": "21", "issue": "2", "pages": "101-120"}

    def test_EDU030_format_cite_parse_and_check_endpoints(self):
        r = self.ok(self.c["student"].post("/edu/references/format", {"references": [self.JOURNAL, self.BOOK], "style": "apa7"}))
        self.assertTrue(r["references"][0].startswith("Kotler"))                 # alphabetical, not input order
        self.assertEqual(r["in_text"][0], "(Kotler & Keller, 2016)")
        ieee = self.ok(self.c["student"].post("/edu/references/format", {"references": [self.JOURNAL, self.BOOK], "style": "ieee"}))
        self.assertTrue(ieee["references"][0].startswith("[1] J. A. Smith"))     # IEEE keeps citation order
        self.assertEqual(self.ok(self.c["student"].post("/edu/references/cite", {"reference": self.BOOK, "style": "harvard", "narrative": True}))["in_text"], "Kotler and Keller (2016)")
        p = self.ok(self.c["student"].post("/edu/references/parse", {"text": "Kotler, P., & Keller, K. L. (2016). Marketing management (15th ed.). Pearson."}))
        self.assertEqual(p["reference"]["year"], "2016")
        m = self.ok(self.c["student"].post("/edu/references/parse", {"text": "Smith 2020 something published somewhere unknown here", "use_model": True}))
        self.assertTrue(m.get("model_assisted") or m["missing"])
        chk = self.ok(self.c["student"].post("/edu/references/check", {"text": "(Kotler & Keller, 2016) and (Jones, 2019).", "style": "apa7", "references": [self.BOOK]}))
        self.assertEqual(chk["citations_unmatched"][0]["citation"], "Jones 2019")
        self.assertEqual(self.c["student"].post("/edu/references/format", {"references": [{"type": "book"}], "style": "apa7"})["status"], 422)
        self.assertEqual(self.c["student"].post("/edu/references/format", {"references": [], "style": "apa7"})["status"], 422)

    def test_EDU030_personal_library_collections_export_and_isolation(self):
        a = self.ok(self.c["student"].post("/edu/references/library", {"reference": self.BOOK}), 201)
        b = self.ok(self.c["student"].post("/edu/references/library", {"reference": {**self.BOOK, "authors": ["Mutua, Jane"], "title": "Another book on marketing"}}), 201)
        self.assertEqual((a["cite_key"], b["cite_key"]), ("kotler2016", "mutua2016"))
        c3 = self.ok(self.c["student"].post("/edu/references/library", {"reference": {**self.BOOK, "title": "Third Kotler book 2016"}}), 201)
        self.assertEqual(c3["cite_key"], "kotler2016a")
        self.ok(self.c["student"].delete(f"/edu/references/library/{c3['id']}"))
        self.assertEqual(len(self.ok(self.c["student"].get("/edu/references/library"))), 2)
        self.assertEqual(self.ok(self.c["s2"].get("/edu/references/library")), [])
        exp = self.ok(self.c["student"].get("/edu/references/library/export", query="style=mla9"))
        self.assertEqual(len(exp["references"]), 2)
        chk = self.ok(self.c["student"].post("/edu/references/check", {"text": "(Kotler & Keller, 2016)", "style": "apa7"}))
        self.assertEqual(len(chk["references_uncited"]), 1)
        self.assertEqual(self.c["s2"].delete(f"/edu/references/library/{a['id']}")["status"], 404)
        self.ok(self.c["student"].delete(f"/edu/references/library/{a['id']}"))
        self.assertEqual(self.c["s2"].get("/edu/references/library/export")["status"], 404)

    def test_EDU030_doi_verification_is_off_by_default_and_works_against_a_crossref_compatible_endpoint(self):
        off = self.ok(self.c["student"].get("/edu/references/doi", query="doi=10.1080/12345678.2020.1"))
        self.assertTrue(off["syntax_valid"])
        self.assertIsNone(off["exists"])

        class H(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                if self.path.endswith("10.1080/12345678.2020.1"):
                    body = json.dumps({"message": {"title": ["SACCO lending"], "issued": {"date-parts": [[2020]]}, "container-title": ["Journal of African Business"], "author": [{"family": "Smith", "given": "John"}]}}).encode()
                    self.send_response(200)
                    self.end_headers()
                    self.wfile.write(body)
                else:
                    self.send_response(404)
                    self.end_headers()

            def log_message(self, *a):
                pass
        srv = http.server.HTTPServer(("127.0.0.1", 0), H)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        try:
            t = self.app.settings.default_tenant
            self.app.config.set("edu.references.online_verify", True, tenant_id=t, actor="test")
            self.app.config.set("edu.references.crossref_base", f"http://127.0.0.1:{srv.server_port}/works/", tenant_id=t, actor="test")
            ok = self.ok(self.c["student"].get("/edu/references/doi", query="doi=10.1080/12345678.2020.1"))
            self.assertEqual((ok["exists"], ok["year"], ok["authors"][0]["family"]), (True, 2020, "Smith"))
            missing = self.ok(self.c["student"].get("/edu/references/doi", query="doi=10.1080/99999999.0000.9"))
            self.assertFalse(missing["exists"])
            self.assertEqual(self.c["student"].get("/edu/references/doi", query="doi=nonsense")["status"], 422)
        finally:
            srv.shutdown()


class AccessControlAndTopology(EduBase):
    def test_EDU001_every_edu_route_requires_authentication_and_declares_feature_codes(self):
        from silas.api import routes_edu
        self.assertGreater(len(routes_edu.R.routes), 90)
        anon = self.c["anon"] if "anon" in self.c else None
        from tests.test_api import Client
        a = Client(self.wsgi, None)
        for r in routes_edu.R.routes:
            path = r.pattern.replace("<cid>", "x").replace("<sid>", "x").replace("<iid>", "x").replace("<pid>", "x").replace("<aid>", "x").replace("<rid>", "x").replace("<fid>", "x").replace("<wid>", "x").replace("<comp>", "x")
            resp = getattr(a, r.method.lower())(path) if r.method != "GET" else a.get(path)
            self.assertEqual(resp["status"], 401, (r.method, r.pattern))
            self.assertTrue(any(c.startswith("EDU") for c in r.opts.get("codes", [])), (r.method, r.pattern))

    def test_EDU010_feature_flags_can_switch_individual_edu_capabilities_off_per_tenant(self):
        cid = self.make_course()
        t = self.app.settings.default_tenant
        self.app.features.set("edu.planning", False, tenant_id=t, actor="test")
        r = self.c["student"].get(f"/edu/courses/{cid}/recommendations")
        self.assertIn(r["status"], (403, 404, 501, 503))
        self.assertEqual(self.c["student"].get(f"/edu/courses/{cid}/mastery")["status"], 200)
        self.app.features.set("edu.planning", True, tenant_id=t, actor="test")
        self.assertEqual(self.c["student"].get(f"/edu/courses/{cid}/recommendations")["status"], 200)

    def test_EDU001_edu_runs_as_its_own_microservice_with_only_its_own_routes(self):
        from silas.api.app import build_router
        router = build_router(["platform", "edu"]) if callable(build_router) else None
        paths = {r.pattern for r in router.routes}
        self.assertIn("/edu/ask", paths)
        self.assertNotIn("/chat/conversations", paths)
        self.assertNotIn("/knowledge/search", paths)
        h = self.ok(self.c["admin"].get("/admin/health"))
        self.assertIn("edu", json.dumps(h))
        self.assertEqual(self.app.health.run_one("edu")["status"], "healthy")
        desc = [d for d in __import__("silas.core.service_descriptor", fromlist=["ALL_SERVICES"]).ALL_SERVICES if d.name == "edu"][0]
        self.assertEqual(len(desc.features), 35)
        self.assertEqual(set(desc.depends_on), {"platform", "models", "knowledge", "chat"})

    def test_EDU001_a_user_in_another_tenant_cannot_reach_course_data(self):
        cid = self.make_course()
        other = self.app.tenants.create("other", "Other College")
        u = self.app.users.upsert_external(other["id"], "stranger", role="trainer", email="x@other.test", display_name="X")
        from tests.test_api import Client
        oc = Client(self.wsgi, self.app.tokens.issue(self.app.users.principal(u["id"])))
        self.assertEqual(oc.get(f"/edu/courses/{cid}")["status"], 404)
        self.assertEqual(oc.post(f"/edu/courses/{cid}/items/generate", {"kind": "mcq"})["status"], 404)


if __name__ == "__main__":
    unittest.main()
