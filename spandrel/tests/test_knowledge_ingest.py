"""KNO004-KNO014: extraction, chunking, embeddings, vector store, classification, metadata, quality."""
import io
import unittest
import zipfile

from silas.errors import DependencyMissing, ValidationError
from silas.knowledge.chunking import Chunker, split_sentences
from silas.knowledge.embedding import HashingEmbedder, pack, unpack
from silas.knowledge.extract import (Extracted, IngestionEngine, Section, extract_csv, extract_docx, extract_html, extract_json, extract_markdown,
                                     extract_pdf, extract_plain, extract_pptx, extract_xlsx, ocr_image, sniff_mime, table_to_text)
from silas.knowledge.repository import assess_quality, classify_document, extract_metadata
from tests.fixtures.office import EXAM_DOCX, FEES_DOCX, make_docx, make_pdf, make_pptx, make_xlsx


class ExtractionTests(unittest.TestCase):
    def test_KNO006_docx_headings_tables_lists_metadata(self):
        ex = extract_docx(make_docx([("h1", "Title"), ("p", "Intro paragraph."), ("li", "item one"), ("table", [["A", "B"], ["1", "2"]]), ("h2", "Sub"), ("p", "Under sub.")], "My Title"))
        kinds = [(s.kind, s.heading) for s in ex.sections]
        self.assertEqual(kinds[0], ("heading", "Title")); self.assertIn(("table", "Title"), kinds); self.assertIn(("paragraph", "Sub"), kinds)
        self.assertTrue(any(s.text == "• item one" for s in ex.sections))
        self.assertIn("| A | B |", ex.text); self.assertIn("| 1 | 2 |", ex.text)
        self.assertEqual((ex.metadata["title"], ex.metadata["creator"]), ("My Title", "Registrar"))
        with self.assertRaises(ValidationError):
            extract_docx(b"not a zip")

    def test_KNO007_xlsx_shared_strings_numbers_sparse_cells_multi_sheet(self):
        ex = extract_xlsx(make_xlsx({"Fees": [["Programme", "Fee"], ["Diploma", 45000], ["Cert", 30000.5]], "Notes": [["only", None, "sparse"]]}))
        self.assertEqual(len(ex.sections), 2)
        self.assertIn("| Diploma | 45000 |", ex.sections[0].text); self.assertIn("30000.5", ex.sections[0].text)
        self.assertIn("| only |  | sparse |", ex.sections[1].text)
        self.assertEqual([s["name"] for s in ex.metadata["sheets"]], ["Fees", "Notes"])

    def test_KNO008_pptx_titles_bullets_notes_in_order(self):
        data = make_pptx([("Welcome", ["Orientation week", "Meet your trainers"], "Greet everyone"), ("Fees", ["Pay by week 2"], None)])
        ex = extract_pptx(data)
        self.assertEqual([s.kind for s in ex.sections], ["slide", "notes", "slide"])
        self.assertTrue(ex.sections[0].text.startswith("Slide 1: Welcome")); self.assertIn("Meet your trainers", ex.sections[0].text)
        self.assertIn("Greet everyone", ex.sections[1].text); self.assertEqual(ex.sections[2].page, 2)

    def test_KNO005_pdf_builtin_fallback_reads_real_pdf_and_warns(self):
        ex = extract_pdf(make_pdf(["Library opens at 8am", "Closes at 8pm on weekdays"]))
        self.assertIn("Library opens at 8am", ex.text); self.assertIn("8pm", ex.text)
        self.assertTrue(any("fallback" in w for w in ex.warnings) or ex.method != "pdf-builtin-fallback")

    def test_KNO009_KNO010_ocr_reports_missing_dependency_precisely(self):
        try:
            import pytesseract, PIL  # noqa
            self.skipTest("OCR stack installed; covered by live OCR tests")
        except ImportError:
            pass
        with self.assertRaises(DependencyMissing) as cm:
            ocr_image(b"\x89PNG....")
        self.assertIn("pip install", cm.exception.detail["install"])
        with self.assertRaises(DependencyMissing):
            IngestionEngine().extract("scan.png", b"\x89PNG\r\n\x1a\n" + b"0" * 50)

    def test_text_formats(self):
        h = extract_html(b"<html><head><title>T</title><style>x{}</style></head><body><h1>Rules</h1><p>No <b>cheating</b>.</p><script>alert(1)</script><h2>Fees</h2><p>Pay.</p></body></html>")
        self.assertEqual(h.metadata["title"], "T"); self.assertNotIn("alert", h.text); self.assertNotIn("x{}", h.text)
        self.assertEqual([(s.kind, s.text) for s in h.sections if s.kind == "heading"], [("heading", "Rules"), ("heading", "Fees")])
        md = extract_markdown("# A\n\ntext a\n\n## B\n\ntext b"); self.assertEqual([s.heading for s in md.sections], ["A", "A", "B", "B"])
        c = extract_csv(b"name;fee\nA;1\nB;2\n"); self.assertIn("| A | 1 |", c.text)
        j = extract_json(b'{"school": "MAU", "depts": [{"name": "Business"}, {"name": "ICT"}]}'); self.assertIn("name: ICT", j.text)
        with self.assertRaises(ValidationError):
            extract_json(b"{bad")
        p = extract_plain("ARTICLE 1\n\nStudents shall behave.\n\n2. Fees\n\nFees are due."); self.assertEqual([s.kind for s in p.sections], ["heading", "paragraph", "heading", "paragraph"])

    def test_sniffing_and_engine_routing_and_limits(self):
        self.assertTrue(sniff_mime("x.bin", FEES_DOCX()).endswith("wordprocessingml.document"))
        self.assertEqual(sniff_mime("x", make_pdf(["a"])), "application/pdf")
        self.assertEqual(sniff_mime("notes.md", b"# hi"), "text/markdown")
        eng = IngestionEngine()
        self.assertIn("Fees Policy", eng.extract("fees.docx", FEES_DOCX()).text)
        with self.assertRaises(ValidationError):
            eng.extract("e.txt", b"")
        with self.assertRaises(ValidationError):
            eng.extract("x.xyz", b"\x00\x01", mime="application/x-unknown")
        self.assertTrue(eng.supported()["always"])

    def test_zip_bomb_and_path_traversal_rejected(self):
        b = io.BytesIO()
        with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("word/document.xml", "<w:document xmlns:w='x'><w:body>" + "A" * 50_000_000 + "</w:body></w:document>")
        with self.assertRaises(ValidationError):
            extract_docx(b.getvalue())
        b = io.BytesIO()
        with zipfile.ZipFile(b, "w") as z:
            z.writestr("../evil.xml", "x"); z.writestr("word/document.xml", "<w:document xmlns:w='x'><w:body/></w:document>")
        with self.assertRaises(ValidationError):
            extract_docx(b.getvalue())

    def test_table_to_text_pads_ragged_rows(self):
        self.assertEqual(table_to_text([["a", "b", "c"], ["1"]]).splitlines()[2], "| 1 |  |  |")


class ChunkingTests(unittest.TestCase):
    def sec(self, *items):
        return Extracted("text/plain", [Section(*i[:1], **i[1]) if isinstance(i, tuple) else Section(i) for i in items])

    def test_KNO013_headings_attach_and_chunks_respect_budget(self):
        body = " ".join(f"Sentence {i} explains the examination rule number {i} in detail." for i in range(150))
        doc = Extracted("text/plain", [Section("Exams", "Exams", 1, kind="heading"), Section(body, "Exams"), Section("Fees", "Fees", 1, kind="heading"), Section("Fees are due in week two of each semester.", "Fees")])
        ch = Chunker(target_tokens=200, max_tokens=300, overlap_tokens=30).chunk(doc)
        self.assertTrue(all(c.token_count <= 330 for c in ch), [c.token_count for c in ch])
        self.assertEqual({c.heading for c in ch}, {"Exams", "Fees"})
        self.assertFalse(any(c.text.strip() == c.heading for c in ch))        # no heading-only chunks
        self.assertEqual([c.ordinal for c in ch], list(range(len(ch))))
        self.assertTrue(ch[0].embed_text().startswith("Exams"))
        # overlap: consecutive chunks of the same long paragraph share trailing/leading sentences
        exams = [c for c in ch if c.heading == "Exams"]
        self.assertTrue(any(set(split_sentences(a.text)[-1:]) & set(split_sentences(b.text)[:3]) for a, b in zip(exams, exams[1:])))

    def test_tables_stay_whole_or_split_with_repeated_header(self):
        rows = [["Programme", "Fee"]] + [[f"Programme number {i}", str(1000 + i)] for i in range(120)]
        doc = Extracted("x", [Section("Fee table", "Fees", kind="heading"), Section(table_to_text(rows), "Fees", kind="table")])
        ch = Chunker(target_tokens=150, max_tokens=250, overlap_tokens=20).chunk(doc)
        tables = [c for c in ch if c.kind == "table"]
        self.assertGreater(len(tables), 1)
        self.assertTrue(all(c.text.startswith("| Programme | Fee |") for c in tables))
        self.assertEqual(sum(c.text.count("Programme number") for c in tables), 120)
        small = Chunker().chunk(Extracted("x", [Section(table_to_text(rows[:4]), kind="table")]))
        self.assertEqual(len(small), 1)

    def test_slides_chunk_per_slide_and_tiny_fragments_merge(self):
        doc = Extracted("x", [Section(f"Slide {i}: T{i}\nbody {i}", f"T{i}", page=i, kind="slide") for i in (1, 2, 3)])
        self.assertEqual([c.page for c in Chunker().chunk(doc)], [1, 2, 3])
        tiny = Extracted("x", [Section("Heading line", "H", kind="heading"), Section("Hi.", "H"), Section("Yo.", "H"), Section("word " * 60, "H")])
        self.assertLessEqual(len(Chunker().chunk(tiny)), 2)

    def test_monster_sentence_is_hard_split_and_invalid_params_rejected(self):
        ch = Chunker(target_tokens=100, max_tokens=150, overlap_tokens=10).chunk(Extracted("x", [Section("w" * 5 + " " + "word " * 3000)]))
        self.assertTrue(len(ch) > 3 and all(c.token_count <= 200 for c in ch))
        with self.assertRaises(ValueError):
            Chunker(target_tokens=100, max_tokens=50, overlap_tokens=10)


class EmbeddingTests(unittest.TestCase):
    def test_KNO014_hashing_embedder_properties(self):
        h = HashingEmbedder(256)
        a, b, c = h.embed_one("tuition fee payment deadline"), h.embed_one("fee payment deadline for tuition"), h.embed_one("football match results")
        dot = lambda x, y: sum(p * q for p, q in zip(x, y))
        self.assertAlmostEqual(dot(a, a), 1.0, places=6); self.assertGreater(dot(a, b), 0.6); self.assertLess(abs(dot(a, c)), 0.2)
        self.assertEqual(h.embed_one("same text"), h.embed_one("same text"))
        self.assertEqual(len(h.embed_one("")), 256)
        self.assertFalse(h.semantic)
        self.assertEqual(unpack(pack([0.5, -1.25])), [0.5, -1.25])


class ClassificationMetadataQuality(unittest.TestCase):
    def test_KNO011_classification(self):
        self.assertEqual(classify_document("Student Handbook 2026", "code of conduct discipline attendance")[0], "handbook")
        self.assertEqual(classify_document("Fee Structure", "tuition fees payment bursary")[:2], ("fees", "finance"))
        self.assertEqual(classify_document("Academic Calendar 2026", "term dates semester dates exams")[0], "calendar")
        self.assertEqual(classify_document("zzz", "qqq"), ("general", "general", 0.0))

    def test_KNO012_metadata_extraction(self):
        ex = IngestionEngine().extract("fees.docx", FEES_DOCX())
        md = extract_metadata("Fees Policy 2026/27", "fees.docx", ex)
        self.assertEqual(md["stated_effective_date"], "1 January 2026"); self.assertEqual(md["stated_version"], "2.1"); self.assertEqual(md["academic_year"], "2026/27")
        self.assertTrue(md["has_tables"]); self.assertIn("Fees Policy 2026/27", md["outline"]); self.assertEqual(md["file_creator"], "Registrar")

    def test_KNO033_quality_assessment(self):
        good = IngestionEngine().extract("e.docx", EXAM_DOCX()); gc = Chunker().chunk(good)
        q, issues = assess_quality(good, gc, extract_metadata("t", "e.docx", good)); self.assertGreaterEqual(q, 0.8, issues)
        bad = Extracted("text/plain", [Section("tiny \ufffd\ufffd")], warnings=["ocr"], metadata={"ocr_confidence": 0.3})
        q2, issues2 = assess_quality(bad, Chunker().chunk(bad), {"word_count": 2, "ocr_confidence": 0.3})
        self.assertLess(q2, 0.3); self.assertTrue(any("OCR" in i for i in issues2) and any("replacement" in i for i in issues2))


if __name__ == "__main__":
    unittest.main()
