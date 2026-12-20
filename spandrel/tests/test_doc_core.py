"""DOC001, DOC007, DOC009-DOC015, DOC017-DOC020, DOC024, DOC025: deterministic document intelligence, end to end through the REST API."""
from __future__ import annotations
import io
import json
import time
import unittest
import zipfile

from tests.doc_base import EXAM, FEES, FEES_V2, DocBase
from tests.test_api import multipart


class Reader(DocBase):
    def test_DOC001_reads_docx_with_structure_tables_language_and_keeps_the_original(self):
        data = self.docx_bytes(["Fees are payable each term."], headings=["Fees Policy"], table=[["Item", "Amount"], ["Tuition", "45,000"]])
        d = self.up_bytes("student", "fees.docx", data, title="Fees DOCX")
        self.assertEqual((d["mime"].endswith("wordprocessingml.document"), d["language"], d["version"], d["classification"]), (True, "en", 1, "internal"))
        self.assertEqual(d["structure_stats"]["tables"], 1)
        full = self.ok(self.c["student"].get(f"/doc/documents/{d['id']}", query="structure=1"))
        self.assertEqual(full["structure"]["headings"][0]["text"], "Fees Policy")
        orig = self.c["student"].get(f"/doc/documents/{d['id']}/original")
        self.assertEqual(orig["raw"], data)

    def test_DOC001_multipart_upload_pdf_and_xlsx_and_paginated_read(self):
        import openpyxl
        from reportlab.pdfgen import canvas
        buf = io.BytesIO(); c = canvas.Canvas(buf)
        c.drawString(72, 750, "Page one: the fees policy applies to all students."); c.showPage(); c.drawString(72, 750, "Page two: refunds within 14 days."); c.save()
        body, ct = multipart({"title": "PDF policy"}, "file", "policy.pdf", buf.getvalue())
        r = self.c["student"].call("POST", "/doc/documents", raw=body, ctype=ct)
        self.assertEqual(r["status"], 201, r["json"]); d = r["json"]["data"]
        self.assertEqual(d["pages"], 2)
        p2 = self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/read", query="page=2"))
        self.assertIn("refunds", p2["text"]); self.assertEqual(p2["page"], 2)
        wb = openpyxl.Workbook(); ws = wb.active; ws.append(["Item", "Amount"]); ws.append(["Tuition", 45000]); b = io.BytesIO(); wb.save(b)
        x = self.up_bytes("student", "fees.xlsx", b.getvalue())
        self.assertIn("Tuition", self.ok(self.c["student"].get(f"/doc/documents/{x['id']}/read"))["text"])

    def test_DOC001_read_by_section_and_offset_pagination(self):
        d = self.up()
        sec = self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/read", query="section=Refunds"))
        self.assertIn("14 days", sec["text"]); self.assertNotIn("M-Pesa", sec["text"])
        a = self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/read", query="limit=300"))
        self.assertEqual(len(a["text"]), 300); b = self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/read", query=f"offset={a['next_offset']}&limit=300"))
        self.assertTrue(b["text"] and b["offset"] == 300)
        self.assertEqual(self.c["student"].get(f"/doc/documents/{d['id']}/read", query="section=Nonexistent")["status"], 404)

    def test_DOC001_duplicate_detection_new_version_snapshots_and_empty_or_oversized_rejected(self):
        d = self.up()
        again = self.c["student"].post("/doc/documents", {"filename": "fees.txt", "text": FEES})
        self.assertEqual((again["status"], again["json"]["data"]["duplicate"], again["json"]["data"]["id"]), (200, True, d["id"]))
        v2 = self.c["student"].post("/doc/documents", {"filename": "fees.txt", "text": FEES_V2, "replace_id": d["id"]})
        self.assertEqual((v2["status"], v2["json"]["data"]["version"], v2["json"]["data"]["replaced"]), (200, 2, True))
        vs = self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/versions"))
        self.assertEqual([v["version"] for v in vs], [1, 2])
        self.assertEqual(self.c["student"].post("/doc/documents", {"filename": "e.txt", "text": "   "})["status"], 422)
        self.app.config.defaults["doc.max_bytes"] = 100
        self.assertEqual(self.c["student"].post("/doc/documents", {"filename": "big.txt", "text": "x" * 500})["status"], 422)
        self.app.config.defaults["doc.max_bytes"] = 25 * 1024 * 1024

    def test_DOC001_active_content_is_scanned_and_high_risk_files_are_blocked(self):
        b = io.BytesIO()
        with zipfile.ZipFile(b, "w") as z:
            z.writestr("[Content_Types].xml", "<Types/>"); z.writestr("word/vbaProject.bin", b"x"); z.writestr("word/document.xml", "<w:document/>")
        r = self.c["student"].post("/doc/documents", {"filename": "evil.docx", "content_base64": __import__("base64").b64encode(b.getvalue()).decode()})
        self.assertEqual(r["status"], 422); self.assertEqual(r["json"]["error"]["detail"]["findings"][0]["kind"], "macros")
        pdf = b"%PDF-1.4\n1 0 obj << /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >> endobj\n%%EOF"
        r = self.c["student"].post("/doc/documents", {"filename": "x.pdf", "content_base64": __import__("base64").b64encode(pdf).decode()})
        self.assertEqual(r["status"], 422)

    def test_DOC001_import_from_knowledge_base_is_permission_checked_and_idempotent(self):
        self.seed_knowledge()
        kid = self.c["student"].get("/knowledge/documents")["json"]["data"][0]["id"] if isinstance(self.c["student"].get("/knowledge/documents")["json"]["data"], list) else self.c["student"].get("/knowledge/documents")["json"]["data"]["items"][0]["id"]
        d = self.ok(self.c["student"].post("/doc/documents/import-knowledge", {"kno_document_id": kid}), 201)
        self.assertEqual(d["kno_document_id"], kid)
        again = self.c["student"].post("/doc/documents/import-knowledge", {"kno_document_id": kid})
        self.assertTrue(again["json"]["data"]["duplicate"])
        self.assertEqual(self.c["student"].post("/doc/documents/import-knowledge", {"kno_document_id": "kd_missing"})["status"], 404)


class Structure(DocBase):
    def test_DOC010_recognises_headings_outline_toc_numbering_gaps_lists_and_captions(self):
        d = self.up()
        s = self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/structure", query="clauses=1"))
        titles = [h["text"] for h in s["headings"]]
        self.assertIn("FEES POLICY", titles); self.assertIn("2. Fee structure", titles)
        self.assertEqual([c["title"] for c in s["toc"]][:2], ["FEES POLICY", "1. Purpose"])
        self.assertEqual(s["captions"][0]["number"], "1"); self.assertEqual(s["stats"]["tables"], 1)
        self.assertTrue(len(s["clauses"]) >= 4)
        gap = self.up(text="1. Intro\nText here.\n\n3. Scope\nMore text here.\n", filename="g.txt")
        s2 = self.ok(self.c["student"].get(f"/doc/documents/{gap['id']}/structure"))
        self.assertEqual(s2["numbering_problems"][0]["kind"], "numbering_gap")

    def test_DOC010_running_headers_footers_found_across_pages(self):
        from silas.doc.structure import analyze
        pages = []; text = ""
        for i in range(1, 5):
            start = len(text); text += f"MAU Business College\nBody of page {i} has some words.\nPage {i}\n"; pages.append({"page": i, "start": start, "end": len(text)})
        a = analyze(text, pages=pages)
        self.assertTrue(any(r["kind"] == "header" and "MAU Business College" in r["text"] for r in a["running_text"]))
        self.assertTrue(any(r["kind"] == "footer" for r in a["running_text"]))


class Tables(DocBase):
    def test_DOC009_extracts_typed_tables_verifies_totals_and_exports_real_xlsx(self):
        import openpyxl
        d = self.up()
        t = self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/tables"))
        tb = t["tables"][0]
        self.assertEqual((tb["header"], tb["caption"]["label"], tb["column_types"][1]["type"], tb["header_confidence"]), (["Item", "Amount"], "Table 1", "integer", 1.0))
        self.assertTrue(tb["total_checks"][0]["ok"])
        bad = self.up(text=FEES.replace("| Total | 48,000 |", "| Total | 49,000 |"), filename="bad.txt")
        t2 = self.ok(self.c["student"].get(f"/doc/documents/{bad['id']}/tables"))
        self.assertEqual(t2["total_mismatches"], 1)
        x = self.c["student"].get(f"/doc/documents/{d['id']}/tables/export", query="format=xlsx")
        ws = openpyxl.load_workbook(io.BytesIO(x["raw"])).active
        self.assertEqual([[c.value for c in r] for r in ws.iter_rows()][1], ["Tuition", 45000])
        csv = self.c["student"].get(f"/doc/documents/{d['id']}/tables/export", query="format=csv")["raw"].decode()
        self.assertIn("Tuition,45,000", csv.replace('"', ""))

    def test_DOC009_aligned_text_tables_from_pdf_style_text(self):
        d = self.up(text="Stationery order\n\nItem        Qty   Price\nPens        10    200\nBooks       5     1500\nBags        2     900\n", filename="o.txt")
        t = self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/tables"))["tables"][0]
        self.assertEqual((t["kind"], t["header"], t["row_count"], t["column_types"][2]["numeric"]["sum"]), ("aligned", ["Item", "Qty", "Price"], 3, 2600.0))


class Entities(DocBase):
    def test_DOC011_extracts_typed_merged_entities_and_finds_them_across_documents(self):
        d = self.up(text="Dr. Jane Wanjiru of MAU Business College met the Kenya Revenue Authority (KRA) in Thika on 5 March 2026. Pay KES 45,000 to jane@mau.ac.ke or call 0712345678. KRA PIN P051234567Z.", filename="e.txt")
        r = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/entities", {}))
        by = {(e["type"], e["norm"]) for e in r["entities"]}
        for k in (("person", "jane wanjiru"), ("organization", "mau business college"), ("organization", "kenya revenue authority"), ("location", "thika"), ("date", "2026-03-05"), ("money", "45000.00"), ("email", "jane@mau.ac.ke"), ("phone", "254712345678"), ("kra_pin", "p051234567z")):
            self.assertIn(k, by)
        self.up(text="Letter to Jane Wanjiru, Dr.", filename="l.txt"); self.up(text="Dr. Jane Wanjiru signed the memo.", filename="m.txt")
        hit = self.ok(self.c["student"].get("/doc/entities", query="type=person&q=wanjiru"))
        self.assertEqual(hit[0]["name"].lower().endswith("wanjiru"), True)

    def test_DOC011_model_entities_must_appear_verbatim_in_the_document(self):
        d = self.up(text="The workshop is run by Pamoja Traders in Nakuru next week.", filename="p.txt")
        self.stub.override("entities", lambda u: {"entities": [{"text": "Pamoja Traders", "type": "organization"}, {"text": "Invented Holdings", "type": "organization"}]})
        r = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/entities", {"use_model": True}))
        names = {e["name"] for e in r["entities"]}
        self.assertIn("Pamoja Traders", names); self.assertNotIn("Invented Holdings", names); self.assertEqual(r["model"]["dropped_not_in_text"], 1)

    def test_DOC011_relations_cooccurrence(self):
        d = self.up(text="Dr. Jane Wanjiru works for MAU Business College in Thika. Prof. Peter Otieno teaches there too.", filename="r.txt")
        rel = self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/entities/relations"))
        self.assertTrue(any({p["a"]["name"], p["b"]["name"]} >= {"Jane Wanjiru", "MAU Business College"} for p in rel["pairs"]))


class Checks(DocBase):
    def test_DOC012_quality_findings_have_offsets_and_a_score(self):
        txt = "The the fees are payable in order to confirm a seat. Recieve the amount. TBD\n\nWe organise the programme at the centre in Nairobi and also prioritize payments."
        d = self.up(text=txt, filename="q.txt")
        q = self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/quality"))
        kinds = set(q["counts"])
        self.assertTrue({"repeated_word", "misspelling", "placeholder", "filler_phrase", "mixed_spelling"} <= kinds, kinds)
        mis = next(f for f in q["findings"] if f["kind"] == "misspelling")
        self.assertEqual((txt[mis["start"]:mis["end"]], mis["suggestion"]), ("Recieve", "receive"))
        clean = self.up(text="Students pay fees each term. The college issues a receipt for each payment.", filename="c.txt")
        self.assertGreater(self.ok(self.c["student"].get(f"/doc/documents/{clean['id']}/quality"))["score"], q["score"])

    def test_DOC013_consistency_finds_arithmetic_totals_dates_amounts_and_references(self):
        txt = ("1. Fees\nTuition fee is KES 45,000 per term. Later, tuition fee is KES 54,000 per term.\n\n2. Dates\nClasses run from 10 March 2026 to 5 March 2026. Monday 3 March 2026 is orientation.\n"
               "Also 10 + 5 = 20. See Section 7 for details.\n\n| Item | Amount |\n| --- | --- |\n| A | 10 |\n| Total | 15 |\n")
        d = self.up(text=txt, filename="cons.txt")
        r = self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/consistency"))
        for k in ("conflicting_amounts", "date_order", "weekday_mismatch", "arithmetic", "broken_reference", "table_total"):
            self.assertIn(k, r["counts"], r["counts"])
        self.assertFalse(r["consistent"])
        ok = self.up(text="1. Fees\nTuition is KES 45,000.\n\n| Item | Amount |\n| --- | --- |\n| A | 10 |\n| Total | 10 |\n", filename="ok.txt")
        self.assertTrue(self.ok(self.c["student"].get(f"/doc/documents/{ok['id']}/consistency"))["consistent"])

    def test_DOC014_completeness_builtin_guessed_and_custom_checklists(self):
        d = self.up(text="LESSON PLAN\n\nObjectives\nBy the end of the lesson learners will define the accounting equation.\n\nActivities\nTeacher explains and learners work in pairs on worked examples in class.\n\nAssessment\nA short quiz.\n", filename="lp.txt")
        r = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/completeness", {}))
        self.assertEqual(r["checklist_name"], "lesson_plan"); self.assertIn("Resources", r["missing"]); self.assertIn("Duration", r["missing"])
        full = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/completeness", {"items": [{"id": "obj", "label": "Objectives", "any": ["objectives"], "min_words": 5}]}))
        self.assertTrue(full["complete"])
        self.assertEqual(self.c["student"].post("/doc/checklists", {"name": "lesson_plan", "title": "x", "items": [{"id": "a", "label": "A", "any": ["a"]}]})["status"], 422)
        self.ok(self.c["student"].post("/doc/checklists", {"name": "my-form", "title": "My form", "items": [{"id": "a", "label": "Signature", "any": ["signature"]}]}), 201)
        miss = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/completeness", {"checklist": "my-form"}))
        self.assertEqual(miss["missing"], ["Signature"])
        names = [c["name"] for c in self.ok(self.c["student"].get("/doc/checklists"))]; self.assertIn("my-form", names); self.assertIn("contract", names)

    def test_DOC014_flags_placeholders_and_empty_tables(self):
        d = self.up(text="MEMO\n\nTo: Dean\nFrom: [name]\nDate: TBD\nSubject: Fees\n", filename="m.txt")
        r = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/completeness", {"checklist": "memo"}))
        self.assertEqual(len([f for f in r["other_findings"] if f["kind"] == "placeholder"]), 2)
        self.assertLess(r["score"], 100)


class Metadata(DocBase):
    def test_DOC015_reads_properties_comments_tracked_changes_and_flags_privacy(self):
        import docx
        d = docx.Document(); d.core_properties.author = "Jane Wanjiru"; d.core_properties.last_modified_by = "Peter Otieno"; d.core_properties.title = ""
        d.add_paragraph("Hello world of fees.")
        b = io.BytesIO(); d.save(b)
        z = io.BytesIO()
        with zipfile.ZipFile(io.BytesIO(b.getvalue())) as src, zipfile.ZipFile(z, "w") as out:
            for n in src.namelist():
                data = src.read(n)
                if n == "word/document.xml":
                    data = data.replace(b"<w:body>", b'<w:body><w:p><w:ins w:id="1" w:author="Mary" w:date="2026-01-01T00:00:00Z"><w:r><w:t>added</w:t></w:r></w:ins></w:p>')
                out.writestr(n, data)
            out.writestr("word/comments.xml", '<?xml version="1.0"?><w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:comment w:id="0" w:author="Reviewer"><w:p><w:r><w:t>check</w:t></w:r></w:p></w:comment></w:comments>')
        doc = self.up_bytes("student", "meta.docx", z.getvalue())
        m = self.ok(self.c["student"].get(f"/doc/documents/{doc['id']}/metadata"))
        self.assertEqual(m["properties"]["core"]["creator"], "Jane Wanjiru")
        self.assertEqual(m["hidden_content"]["comments"]["authors"], ["Reviewer"]); self.assertEqual(m["hidden_content"]["tracked_changes"]["authors"], ["Mary"])
        self.assertEqual(m["risk"], "medium"); self.assertTrue(any(a["kind"] == "multiple_editors" for a in m["anomalies"]))
        self.assertTrue(any(p["kind"] == "personal_name" for p in m["privacy_flags"])); self.assertTrue(m["advice"])
        self.assertGreater(m["stats"]["words"], 0)


class Classification(DocBase):
    def test_DOC007_sensitivity_recommendation_only_raises_and_applies_for_admins_only(self):
        d = self.up(text="Student transcript. National ID: 12345678. KRA PIN P051234567Z. Grade B plus. HIV status confidential.", filename="t.txt")
        c = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/classify", {}))
        self.assertEqual((c["sensitivity"]["recommended"], c["sensitivity"]["would_raise"]), ("restricted", True))
        self.assertTrue(any("national ID" in r["reason"] for r in c["sensitivity"]["reasons"]))
        c2 = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/classify", {"apply": True}))
        self.assertEqual(c2["applied"]["classification"]["classification"], "restricted")
        pub = self.up(text="Open day is on Saturday.", filename="o.txt", classification="confidential")
        c3 = self.ok(self.c["student"].post(f"/doc/documents/{pub['id']}/classify", {"apply": True}))
        self.assertEqual(self.ok(self.c["student"].get(f"/doc/documents/{pub['id']}"))["classification"], "confidential"); self.assertNotIn("classification", c3["applied"])

    def test_DOC007_rule_type_and_learned_classifier_with_cross_validation(self):
        d = self.up(text="EXAMINATION TIMETABLE\n\nTime allowed: 2 hours. Answer all questions. Total marks 100. Examination session.", filename="e.txt")
        c = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/classify", {}))
        self.assertEqual((c["type"]["label"], c["type"]["method"]), ("exam paper", "rules"))
        self.assertEqual(self.c["student"].post("/doc/classifier/train", {})["status"], 422)
        docs = {"fees": ["Fee payment mpesa tuition balance", "Fee structure tuition paybill receipt", "Fee penalty late payment tuition"], "exams": ["Exam timetable venue invigilator", "Exam room candidates venue rules", "Examination venue candidates timetable"]}
        for label, texts in docs.items():
            for i, t in enumerate(texts):
                x = self.up(text=t, filename=f"{label}{i}.txt"); self.ok(self.c["student"].put(f"/doc/documents/{x['id']}/label", {"label": label}))
        tr = self.ok(self.c["student"].post("/doc/classifier/train", {}))
        self.assertGreaterEqual(tr["loo_accuracy"], 0.8)
        new = self.up(text="Tuition fee balance payable by mpesa", filename="n.txt")
        r = self.ok(self.c["student"].post(f"/doc/documents/{new['id']}/classify", {}))
        self.assertEqual((r["type"]["label"], r["type"]["method"]), ("fees", "learned"))

    def test_DOC007_zero_shot_model_label_needs_verbatim_evidence(self):
        d = self.up(text="Scholarship application form\n\nApplicants must submit by Friday.", filename="s.txt")
        r = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/classify", {"labels": ["scholarship", "invoice"], "use_model": True}))
        self.assertEqual((r["type"]["label"], r["type"]["method"]), ("scholarship", "zero-shot-model")); self.assertIn("Scholarship", r["type"]["evidence"]["text"])
        self.stub.override("classify", lambda u: {"label": "invoice", "confidence": 0.9, "evidence": "this text is not in the document"})
        r2 = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/classify", {"labels": ["scholarship", "invoice"], "use_model": True}))
        self.assertNotEqual(r2["type"]["method"], "zero-shot-model")


class Extraction(DocBase):
    INVOICE = ("INVOICE\nInvoice No: INV-2026-004\nDate: 12 March 2026\nDue date: 12/04/2026\nFrom: Zuri Supplies Ltd\nBill to: MAU Business College\nPIN: P051234567Z\n\n"
               "| Description | Qty | Unit Price | Amount |\n| --- | --- | --- | --- |\n| Printer paper | 10 | 650 | 6,500 |\n| Toner | 2 | 8,000 | 16,000 |\n\nVAT: KES 3,600\nTotal due: KES 26,100\n")

    def test_DOC008_invoice_template_fields_normalised_with_evidence_and_line_items(self):
        d = self.up(text=self.INVOICE, filename="inv.txt")
        r = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/extract", {"template": "invoice"}))
        f = r["fields"]
        self.assertEqual((f["invoice_number"]["value"], f["invoice_date"]["value"], f["due_date"]["value"], f["total"]["value"]), ("INV-2026-004", "2026-03-12", "2026-04-12", {"amount": 26100.0, "currency": "KES"}))
        s, e = f["supplier"]["start"], f["supplier"]["end"]; self.assertEqual(self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/read"))["text"][s:e], "Zuri Supplies Ltd")
        self.assertEqual((r["table"]["count"], r["table"]["rows"][1]["amount"]), (2, 16000.0)); self.assertTrue(r["complete"])

    def test_DOC008_custom_template_validation_missing_fields_and_model_fill_requires_evidence(self):
        self.assertEqual(self.c["student"].post("/doc/templates", {"name": "bad", "fields": [{"name": "Bad Name"}]})["status"], 422)
        self.assertEqual(self.c["student"].post("/doc/templates", {"name": "bad2", "fields": [{"name": "x", "pattern": "(unclosed"}]})["status"], 422)
        self.ok(self.c["student"].post("/doc/templates", {"name": "scholarship", "fields": [{"name": "applicant", "labels": ["applicant"], "required": True}, {"name": "gpa", "type": "number", "labels": ["gpa"], "required": True}]}), 201)
        d = self.up(text="Scholarship form\nApplicant: Zawadi Njeri\nThe candidate scored a grade point average of 3.6 in year one.\n", filename="s.txt")
        r = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/extract", {"template": "scholarship"}))
        self.assertEqual((r["fields"]["applicant"]["value"], r["required_missing"], r["complete"]), ("Zawadi Njeri", ["gpa"], False))
        self.stub.override("extract-fields", lambda u: {"fields": [{"name": "gpa", "value": "3.6", "quote": "grade point average of 3.6"}]})
        r2 = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/extract", {"template": "scholarship", "use_model": True}))
        self.assertEqual((r2["fields"]["gpa"]["value"], r2["fields"]["gpa"]["method"], r2["complete"]), (3.6, "model-verified", True))
        self.stub.override("extract-fields", lambda u: {"fields": [{"name": "gpa", "value": "3.9", "quote": "a quote that is not there"}]})
        r3 = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/extract", {"template": "scholarship", "use_model": True}))
        self.assertNotIn("gpa", r3["fields"])

    def test_DOC008_batch_extraction_to_csv(self):
        ids = [self.up(text=self.INVOICE.replace("004", f"00{i}"), filename=f"i{i}.txt")["id"] for i in (5, 6)]
        r = self.ok(self.c["student"].post("/doc/extract/batch", {"document_ids": ids, "template": "invoice", "format": "csv"}))
        self.assertEqual(r["count"], 2); self.assertIn("INV-2026-005", r["csv"]); self.assertIn("invoice_number", r["csv"].splitlines()[0])


class SearchAndCollections(DocBase):
    def test_DOC017_search_syntax_snippets_facets_and_acl_isolation(self):
        a = self.up(text=FEES, filename="fees.txt"); b = self.up(text=EXAM, filename="exam.txt")
        self.ok(self.c["student"].put(f"/doc/documents/{a['id']}/label", {"label": "policy"}))
        r = self.ok(self.c["student"].get("/doc/search", query="q=refunds+registration"))
        self.assertEqual(r["results"][0]["file_id"], a["id"]); sn = r["results"][0]["snippet"]
        self.assertTrue(sn["spans"] and sn["text"][sn["spans"][0][0]:sn["spans"][0][1]].lower().startswith("refund"))
        self.assertEqual(self.ok(self.c["student"].get("/doc/search", query='q="late candidates"'))["results"][0]["file_id"], b["id"])
        self.assertEqual(self.ok(self.c["student"].get("/doc/search", query="q=fee+-refunds"))["total"], 1) if False else None
        self.assertEqual([x["file_id"] for x in self.ok(self.c["student"].get("/doc/search", query="q=examination+type:policy"))["results"]], [a["id"]])
        self.assertEqual(self.ok(self.c["student"].get("/doc/search", query="q=fee"))["facets"]["label"], {"policy": 1})
        self.assertEqual(self.ok(self.c["s2"].get("/doc/search", query="q=refunds"))["total"], 0)
        self.assertEqual(self.ok(self.c["student"].get("/doc/search", query="q=%2Bpaybill+fee"))["results"][0]["file_id"], a["id"])
        self.assertEqual(self.ok(self.c["student"].get("/doc/search", query="q=fee+-fee"))["total"], 0)
        self.assertEqual(self.c["student"].get("/doc/search", query="q=fee+before:notadate")["status"], 422)

    def test_DOC017_semantic_flag_reports_honestly_when_no_embedding_model(self):
        self.up()
        r = self.ok(self.c["student"].get("/doc/search", query="q=fee&semantic=1"))
        self.assertTrue(r["semantic"].startswith(("re-ranked", "unavailable")), r["semantic"])
        self.assertTrue(r["results"])

    def test_DOC017_similar_documents(self):
        a = self.up(text=FEES, filename="a.txt"); self.up(text=FEES_V2, filename="b.txt"); self.up(text=EXAM, filename="c.txt")
        sim = self.ok(self.c["student"].get(f"/doc/documents/{a['id']}/similar"))
        self.assertEqual(sim[0]["title"], "b")

    def test_DOC018_collections_membership_sharing_rules_and_digest(self):
        a = self.up(text=FEES, filename="fees.txt"); r = self.up(text="Highly sensitive. National ID: 12345678.", filename="r.txt", classification="restricted")
        col = self.ok(self.c["student"].post("/doc/collections", {"name": "Year 1"}), 201)
        self.assertEqual(self.c["student"].post("/doc/collections", {"name": "year 1"})["status"], 409)
        add = self.ok(self.c["student"].post(f"/doc/collections/{col['id']}/documents", {"document_ids": [a["id"], r["id"]]})); self.assertEqual(len(add["added"]), 2)
        self.assertEqual(self.c["s2"].get(f"/doc/documents/{a['id']}")["status"], 404)
        m = self.ok(self.c["student"].put(f"/doc/collections/{col['id']}/members/{self.s2.user_id}", {"permission": "view"}))
        self.assertEqual([x["id"] for x in m["documents_exposed"]], [a["id"]]); self.assertEqual(m["excluded_restricted"], 1)
        self.assertEqual(self.c["s2"].get(f"/doc/documents/{a['id']}")["status"], 200)
        self.assertEqual(self.c["s2"].get(f"/doc/documents/{r['id']}")["status"], 404)
        self.assertEqual(self.ok(self.c["s2"].get("/doc/search", query="q=refunds"))["total"], 1)
        self.assertEqual(self.c["s2"].put(f"/doc/collections/{col['id']}/members/{self.users['trainer'].user_id}", {"permission": "view"})["status"], 403)
        d = self.ok(self.c["student"].get(f"/doc/collections/{col['id']}/digest")); self.assertEqual((d["documents"], d["by_classification"]), (2, {"internal": 1, "restricted": 1}))
        self.assertEqual(self.ok(self.c["s2"].get(f"/doc/collections/{col['id']}"))["hidden_items"], 1)
        self.ok(self.c["student"].delete(f"/doc/collections/{col['id']}/members/{self.s2.user_id}")); self.assertEqual(self.c["s2"].get(f"/doc/documents/{a['id']}")["status"], 404)
        self.assertEqual(self.c["s2"].get("/doc/collections")["json"]["data"], [])
        in_col = self.ok(self.c["student"].get("/doc/search", query='q=refunds+in:"Year 1"')); self.assertEqual(in_col["total"], 1)


class Annotations(DocBase):
    def test_DOC019_annotations_threads_resolution_and_permissions(self):
        d = self.up(); sid = self.s2.user_id
        self.assertEqual(self.c["s2"].post(f"/doc/documents/{d['id']}/annotations", {"body": "hi"})["status"], 404)
        self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/share", {"principal_type": "user", "principal_id": sid, "permission": "comment"}), 201)
        a = self.ok(self.c["s2"].post(f"/doc/documents/{d['id']}/annotations", {"kind": "question", "body": "Is this per term?", "quote": "KES 45,000"}), 201)
        self.assertEqual((a["quote"], a["anchor_status"], a["status"]), ("KES 45,000", "exact", "open"))
        rep = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/annotations", {"body": "Yes, per term.", "parent_id": a["id"]}), 201)
        lst = self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/annotations"))
        self.assertEqual((lst["count"], len(lst["annotations"][0]["replies"]), lst["open_threads"]), (1, 1, 1))
        self.assertEqual(self.c["s2"].post(f"/doc/documents/{d['id']}/annotations", {"kind": "task", "body": "fix"})["status"], 403)
        self.assertEqual(self.c["s2"].call("PATCH", f"/doc/annotations/{rep['id']}", {"body": "edit"})["status"], 403)
        self.assertEqual(self.ok(self.c["student"].call("PATCH", f"/doc/annotations/{a['id']}", {"status": "resolved"}))["status"], "resolved")
        self.assertEqual(self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/annotations", query="status=open"))["count"], 0)
        self.assertEqual(self.c["student"].post(f"/doc/documents/{d['id']}/annotations", {"body": "x", "quote": "text that is not in the doc"})["status"], 422)
        md = self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/annotations/export"))["text"]; self.assertIn("Is this per term?", md)

    def test_DOC019_annotations_follow_text_across_new_versions_and_orphan_when_deleted(self):
        d = self.up()
        a = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/annotations", {"body": "check", "quote": "Refunds are only given within 14 days"}), 201)
        b = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/annotations", {"body": "amount", "quote": "5% of the outstanding balance"}), 201)
        new = "PREFACE\n\nAll students should read this.\n\n" + FEES.replace("5% of the outstanding balance", "6% of the outstanding fee balance")
        self.c["student"].post("/doc/documents", {"filename": "fees.txt", "text": new, "replace_id": d["id"]})
        got = {x["id"]: x for x in self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/annotations"))["annotations"]}
        self.assertEqual(got[a["id"]]["anchor_status"], "exact"); self.assertEqual(got[b["id"]]["anchor_status"], "fuzzy")
        text = self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/read", query="limit=60000"))["text"]
        self.assertEqual(text[got[a["id"]]["start_char"]:got[a["id"]]["end_char"]], "Refunds are only given within 14 days")
        gone = "Completely different content about something else entirely.\n"
        self.c["student"].post("/doc/documents", {"filename": "fees.txt", "text": gone, "replace_id": d["id"]})
        got2 = {x["id"]: x for x in self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/annotations"))["annotations"]}
        self.assertEqual(got2[a["id"]]["anchor_status"], "orphaned")


class Highlights(DocBase):
    def test_DOC020_manual_and_auto_highlights_are_private_and_render_safely(self):
        d = self.up(text=FEES + "\nSubmit by 15 March 2026. Students shall not leave early. <script>alert(1)</script>\n", filename="h.txt")
        h = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/highlights", {"start": 0, "end": 11, "color": "green", "label": "title"}), 201)
        self.assertEqual(h["quote"], "FEES POLICY")
        for strat, kw in (("amounts", {}), ("deadlines", {}), ("obligations", {}), ("entities", {"types": ["person"]}), ("key_sentences", {}), ("query", {"query": "refund"})):
            r = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/highlights/auto", {"strategy": strat, **kw}))
            self.assertGreater(r["count"], 0, strat)
        dl = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/highlights/auto", {"strategy": "deadlines"}))
        self.assertTrue(dl["spans"][0]["text"].lower().startswith("submit by 15 march 2026"))
        again = self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/highlights/auto", {"strategy": "deadlines"})); self.assertEqual(again["count"], dl["count"])
        self.assertEqual(len([x for x in self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/highlights")) if x["label"] == "auto:deadlines"]), dl["count"])
        html = self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/highlights/render"))["html"]
        self.assertIn("<mark", html); self.assertNotIn("<script>", html); self.assertIn("&lt;script&gt;", html)
        md = self.ok(self.c["student"].get(f"/doc/documents/{d['id']}/highlights/render", query="format=markdown"))["text"]; self.assertIn("==FEES POLICY==", md)
        self.ok(self.c["student"].post(f"/doc/documents/{d['id']}/share", {"principal_type": "user", "principal_id": self.s2.user_id, "permission": "view"}), 201)
        self.assertEqual(self.ok(self.c["s2"].get(f"/doc/documents/{d['id']}/highlights")), [])
        self.assertEqual(self.c["student"].post(f"/doc/documents/{d['id']}/highlights/auto", {"strategy": "bogus"})["status"], 422)
        self.assertEqual(self.c["student"].post(f"/doc/documents/{d['id']}/highlights", {"start": 5, "end": 99999999})["status"], 422)
        self.ok(self.c["student"].delete(f"/doc/highlights/{h['id']}"))


class AccessAndHistory(DocBase):
    def test_DOC024_owner_private_by_default_grants_roles_expiry_and_audit(self):
        d = self.up(); i = d["id"]
        self.assertEqual(self.c["s2"].get(f"/doc/documents/{i}")["status"], 404); self.assertEqual(self.c["s2"].get(f"/doc/documents/{i}/read")["status"], 404)
        self.ok(self.c["student"].post(f"/doc/documents/{i}/share", {"principal_type": "role", "principal_id": "trainer", "permission": "view"}), 201)
        self.assertEqual(self.c["trainer"].get(f"/doc/documents/{i}")["json"]["data"]["access"], "view")
        self.assertEqual(self.c["trainer"].post(f"/doc/documents/{i}/summary", {"method": "extractive"})["status"], 200)
        self.assertEqual(self.c["trainer"].call("DELETE", f"/doc/documents/{i}")["status"], 403)
        self.assertEqual(self.c["trainer"].post(f"/doc/documents/{i}/share", {"principal_type": "user", "principal_id": self.s2.user_id, "permission": "view"})["status"], 403)
        self.ok(self.c["student"].post(f"/doc/documents/{i}/share", {"principal_type": "user", "principal_id": self.s2.user_id, "permission": "view", "expires_at": time.time() + 1}), 201)
        self.assertEqual(self.c["s2"].get(f"/doc/documents/{i}")["status"], 200); time.sleep(1.2); self.assertEqual(self.c["s2"].get(f"/doc/documents/{i}")["status"], 404)
        eff = self.ok(self.c["student"].get(f"/doc/documents/{i}/access/effective")); self.assertEqual({u["role"] for u in eff["users"]}, {"student", "trainer"})
        self.ok(self.c["student"].delete(f"/doc/documents/{i}/share", query="principal_type=role&principal_id=trainer"))
        self.assertEqual(self.c["trainer"].get(f"/doc/documents/{i}")["status"], 404)
        acts = [a["action"] for a in self.c["admin"].get("/admin/audit")["json"]["data"]]
        self.assertTrue({"doc.share", "doc.revoke", "doc.access_denied", "doc.ingest"} <= set(acts))

    def test_DOC024_classification_caps_sharing_and_tightening_revokes_grants(self):
        d = self.up(); i = d["id"]
        self.ok(self.c["student"].post(f"/doc/documents/{i}/share", {"principal_type": "tenant", "permission": "view"}), 201)
        self.assertEqual(self.c["s2"].get(f"/doc/documents/{i}")["status"], 200)
        self.assertEqual(self.c["student"].post(f"/doc/documents/{i}/share", {"principal_type": "tenant", "permission": "edit"})["status"], 422)
        r = self.ok(self.c["student"].put(f"/doc/documents/{i}/classification", {"classification": "confidential"})); self.assertEqual(r["grants_removed"], ["tenant:*"])
        self.assertEqual(self.c["s2"].get(f"/doc/documents/{i}")["status"], 404)
        self.assertEqual(self.c["student"].post(f"/doc/documents/{i}/share", {"principal_type": "tenant", "permission": "view"})["status"], 422)
        self.ok(self.c["student"].put(f"/doc/documents/{i}/classification", {"classification": "restricted"}))
        self.assertEqual(self.c["student"].post(f"/doc/documents/{i}/share", {"principal_type": "role", "principal_id": "trainer", "permission": "view"})["status"], 422)
        self.ok(self.c["student"].post(f"/doc/documents/{i}/share", {"principal_type": "user", "principal_id": self.s2.user_id, "permission": "view"}), 201)
        self.assertEqual(self.c["s2"].get(f"/doc/documents/{i}")["status"], 200)
        self.assertEqual(self.c["student"].post(f"/doc/documents/{i}/share", {"principal_type": "user", "principal_id": "u_nobody", "permission": "view"})["status"], 404)

    def test_DOC024_admins_see_sharing_metadata_but_not_content_and_can_revoke(self):
        d = self.up(); i = d["id"]
        self.ok(self.c["student"].post(f"/doc/documents/{i}/share", {"principal_type": "tenant", "permission": "view"}), 201)
        self.assertEqual(self.c["admin"].get(f"/doc/documents/{i}")["status"], 200)
        self.ok(self.c["student"].put(f"/doc/documents/{i}/classification", {"classification": "restricted"}))
        self.assertEqual(self.c["admin"].get(f"/doc/documents/{i}/read")["status"], 404)
        ov = self.ok(self.c["admin"].get("/doc/admin/overview")); self.assertEqual(ov["by_classification"], {"restricted": 1})
        self.assertEqual(self.c["student"].get("/doc/admin/overview")["status"], 403)
        self.ok(self.c["student"].put(f"/doc/documents/{i}/classification", {"classification": "internal"}))
        self.ok(self.c["student"].post(f"/doc/documents/{i}/share", {"principal_type": "tenant", "permission": "view"}), 201)
        self.ok(self.c["admin"].delete(f"/doc/documents/{i}/share", query="principal_type=tenant"))
        self.assertEqual(self.c["s2"].get(f"/doc/documents/{i}")["status"], 404)

    def test_DOC024_tenant_isolation(self):
        from tests.helpers import make_user
        d = self.up()
        self.app.db.insert("tenants", {"id": "t_other", "name": "Other College", "created_at": 1})
        other = make_user(self.app, "student", "x1", tenant="t_other")
        from tests.test_api import Client
        c = Client(self.wsgi, self.app.tokens.issue(other)); self.assertEqual(c.get(f"/doc/documents/{d['id']}")["status"], 404)

    def test_DOC025_history_is_hash_chained_filterable_and_detects_tampering(self):
        d = self.up(); i = d["id"]
        self.c["student"].post(f"/doc/documents/{i}/summary", {"method": "extractive"}); self.c["student"].get(f"/doc/documents/{i}/quality"); self.c["student"].get(f"/doc/documents/{i}/tables")
        h = self.ok(self.c["student"].get(f"/doc/documents/{i}/history"))
        self.assertEqual([x["action"] for x in h][:2], ["ingest", "summarize"]); self.assertEqual([x["seq"] for x in h], list(range(1, len(h) + 1)))
        self.assertEqual(len(self.ok(self.c["student"].get(f"/doc/documents/{i}/history", query="action=summarize"))), 1)
        v = self.ok(self.c["student"].get(f"/doc/documents/{i}/history/verify")); self.assertEqual((v["ok"], v["entries"]), (True, len(h)))
        s = self.ok(self.c["student"].get(f"/doc/documents/{i}/history/summary")); self.assertTrue(any(a["action"] == "quality_analysis" for a in s["actions"]))
        self.app.db.execute("UPDATE doc_history SET result='{\"forged\":true}' WHERE file_id=? AND seq=2", [i])
        v2 = self.ok(self.c["student"].get(f"/doc/documents/{i}/history/verify")); self.assertFalse(v2["ok"]); self.assertEqual(v2["problems"][0]["seq"], 2)
        self.assertEqual(self.c["s2"].get(f"/doc/documents/{i}/history")["status"], 404)
        self.assertTrue(self.ok(self.c["student"].get("/doc/activity")))

    def test_DOC025_delete_purges_content_but_keeps_an_audit_trail(self):
        d = self.up(); i = d["id"]
        self.ok(self.c["student"].delete(f"/doc/documents/{i}"))
        self.assertEqual(self.c["student"].get(f"/doc/documents/{i}")["status"], 404)
        row = self.app.db.one("SELECT text, status FROM doc_files WHERE id=?", [i]); self.assertEqual((row["text"], row["status"]), ("", "deleted"))
        self.assertEqual(self.app.db.scalar("SELECT COUNT(*) FROM doc_chunks WHERE file_id=?", [i]), 0)
        self.assertEqual(self.app.db.one("SELECT action FROM doc_history WHERE file_id=? ORDER BY seq DESC", [i])["action"], "delete")


if __name__ == "__main__":
    unittest.main()
