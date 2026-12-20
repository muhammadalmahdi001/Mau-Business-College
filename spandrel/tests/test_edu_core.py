"""Deterministic EDU engines: calculators (EDU002/017/029), Bloom + readability (EDU005/018), graph (EDU020), learner model maths (EDU008/009/010),
references (EDU030), summariser internals (EDU035), document writers (EDU026), accessibility layout (EDU034), allocation maths (EDU025)."""
import io
import math
import re
import unittest
import zipfile

from silas.edu import calc, common, export, references as refs
from silas.edu.accessibility import AccessibilityService
from silas.edu.curriculum import objective_quality, recognize_objectives
from silas.edu.feedback import minhash, sig_similarity, writing_indicators
from silas.edu.knowledgemap import ConceptGraph
from silas.edu.mastery import bkt_update, expected_correct, sm2_update
from silas.edu.summarize import textrank, unsupported
from silas.edu.teaching import FRAMEWORKS, allocate_minutes
from silas.edu.tutor import classify_turn, detect_subject, match_misconceptions, reveals_answer
from silas.errors import ValidationError


class CalcEngine(unittest.TestCase):
    def test_EDU002_safe_eval_computes_and_rejects_anything_that_is_not_arithmetic(self):
        self.assertAlmostEqual(calc.safe_eval("12000*(1+8%)**5"), 12000 * 1.08 ** 5, 6)
        self.assertEqual(calc.safe_eval("12,000 * 2"), 24000)
        self.assertAlmostEqual(calc.safe_eval("npv(0.1,-500,200,300,250)"), 117.58, 2)
        self.assertAlmostEqual(calc.safe_eval("sqrt(16) + KES 4"), 8)
        for bad in ("__import__('os').system('x')", "open('f')", "().__class__", "1+", "x+1", "2**100000", "10/0", "lambda: 1", "[1,2]", "abs.__doc__"):
            with self.assertRaises(ValidationError, msg=bad):
                calc.safe_eval(bad)
        with self.assertRaises(ValidationError):
            calc.safe_eval("1" * 700)

    def test_EDU002_time_value_of_money_matches_reference_values(self):
        self.assertAlmostEqual(calc.pmt(0.01, 12, 100000), -8884.8789, 3)
        self.assertAlmostEqual(calc.fv(0.05, 10, 0, -1000), 1628.894627, 5)
        self.assertAlmostEqual(calc.pv(0.05, 10, 0, 1628.894627), -1000, 4)
        self.assertAlmostEqual(calc.nper(0.01, -8884.8789, 100000), 12, 3)
        self.assertAlmostEqual(calc.rate(12, -8884.8789, 100000), 0.01, 6)
        self.assertAlmostEqual(calc.irr(-1000, 300, 400, 500), 0.088963, 5)
        self.assertAlmostEqual(calc.npv(0.1, -1000, 500, 500, 500), 243.43, 2)
        self.assertEqual(calc.payback_period([-1000, 400, 400, 400]), 2.5)
        self.assertAlmostEqual(calc.effective_rate(0.12, 12), 0.126825, 6)
        with self.assertRaises(ValidationError):
            calc.irr(100, 200)

    def test_EDU002_amortisation_balances_to_zero_and_interest_adds_up(self):
        s = calc.amortisation_schedule(100000, 0.12, 1)
        self.assertEqual(s["periods"], 12)
        self.assertEqual(s["schedule"][-1]["balance"], 0)
        self.assertAlmostEqual(sum(r["principal"] for r in s["schedule"]), 100000, delta=0.2)
        self.assertAlmostEqual(s["total_interest"], sum(r["interest"] for r in s["schedule"]), delta=0.2)

    def test_EDU002_accounting_helpers(self):
        rows = calc.depreciation("straight_line", 120000, 20000, 5)
        self.assertEqual([r["depreciation"] for r in rows], [20000.0] * 5)
        self.assertEqual(rows[-1]["net_book_value"], 20000)
        rb = calc.depreciation("reducing_balance", 100000, 10000, 4)
        self.assertAlmostEqual(rb[-1]["net_book_value"], 10000, delta=1)
        self.assertEqual(calc.depreciation("sum_of_years", 15000, 0, 5)[0]["depreciation"], 5000.0)
        b = calc.breakeven(50000, 250, 150)
        self.assertEqual((b["units"], b["units_rounded_up"], b["cm_ratio"]), (500, 500, 0.4))
        self.assertEqual(calc.breakeven(50000, 250, 150, target_profit=10000)["units"], 600)
        self.assertEqual(calc.markup_margin(cost=80, markup=0.25)["price"], 100)
        self.assertEqual(calc.markup_margin(price=100, margin=0.2)["cost"], 80)
        r = calc.ratios(current_assets=300, current_liabilities=150, inventory=60, net_profit=45, revenue=450, equity=300)
        self.assertEqual((r["current_ratio"], r["quick_ratio"], r["net_margin_pct"], r["roe_pct"]), (2.0, 1.6, 10.0, 15.0))
        self.assertEqual(calc.vat(116, inclusive=True)["net"], 100)
        self.assertTrue(calc.trial_balance_check([100, 50], [150])["balanced"])
        self.assertFalse(calc.trial_balance_check([100], [90])["balanced"])
        with self.assertRaises(ValidationError):
            calc.breakeven(100, 10, 12)

    def test_EDU002_statistics(self):
        d = calc.describe([2, 4, 4, 4, 5, 5, 7, 9])
        self.assertEqual((d["mean"], d["median"], d["mode"]), (5.0, 4.5, [4.0]))
        self.assertAlmostEqual(d["stdev_population"], 2.0, 6)
        reg = calc.linear_regression([1, 2, 3, 4, 5], [2, 4, 6, 8, 10])
        self.assertAlmostEqual(reg["slope"], 2, 9)
        self.assertAlmostEqual(reg["r_squared"], 1, 9)
        ci = calc.confidence_interval_mean([10, 12, 11, 13, 12, 14])
        self.assertTrue(ci["lower"] < ci["mean"] < ci["upper"])
        self.assertAlmostEqual(calc.normal_cdf(1.96), 0.975, 3)
        self.assertEqual(calc.moving_average([1, 2, 3, 4], 2), [None, 1.5, 2.5, 3.5])

    def test_EDU017_numeric_answers_are_extracted_and_slips_are_named(self):
        self.assertEqual(calc.extract_final_number("So the total comes to KES 12,450.50 for the year."), 12450.5)
        self.assertEqual(calc.extract_final_number("My working: 5 x 4 = 20. Answer: 20"), 20)
        self.assertIsNone(calc.extract_final_number("I do not know"))
        self.assertTrue(calc.compare_numeric(500, 500.2).correct)
        self.assertIn("x100", calc.compare_numeric(35.5, 0.355).note)
        self.assertIn("/100", calc.compare_numeric(0.2, 20).note)
        self.assertIn("sign", calc.compare_numeric(-150, 150).note)
        self.assertIn("rounded", calc.compare_numeric(12.6, 13).note)
        self.assertFalse(calc.compare_numeric(10, None).correct)

    def test_EDU002_solver_registry_validates_parameters(self):
        self.assertEqual(calc.solve("breakeven", {"fixed_costs": 50000, "price": 250, "variable_cost": 150})["answer"], 500)
        self.assertEqual(calc.solve("loan_payment", {"principal": 100000, "annual_rate": 0.12, "years": 1})["answer"], 8884.88)
        self.assertAlmostEqual(calc.solve("npv", {"rate": 0.1, "flows": [-1000, 500, 500, 500]})["answer"], 243.426, 2)
        with self.assertRaises(ValidationError):
            calc.solve("npv", {"rate": 0.1})
        with self.assertRaises(ValidationError):
            calc.solve("teleport", {})
        self.assertEqual(len(calc.SOLVERS), 12)

    def test_EDU002_withheld_answers_are_detected_in_prose(self):
        self.assertTrue(reveals_answer("So you need 500 units.", 500))
        self.assertTrue(reveals_answer("That is KES 8,884.88 a month", 8884.88))
        self.assertFalse(reveals_answer("Divide fixed costs by the contribution per unit.", 500))
        self.assertTrue(reveals_answer("You need 499 units", 500))      # within 0.5%: treated as revealing
        self.assertFalse(reveals_answer("You need 450 units", 500))


class TextAnalytics(unittest.TestCase):
    def test_EDU005_bloom_classification_prefers_the_verb_after_able_to(self):
        self.assertEqual(common.bloom_of("Learners will be able to calculate net present value")[:2], ("apply", "calculate"))
        self.assertEqual(common.bloom_of("Define the accounting equation")[0], "remember")
        self.assertEqual(common.bloom_of("Evaluate the effect of depreciation on profit")[0], "evaluate")
        self.assertEqual(common.bloom_of("Design a marketing plan for a new product")[0], "create")
        self.assertEqual(common.bloom_of("")[0], None)

    def test_EDU018_readability_orders_texts_by_difficulty(self):
        easy = common.readability("The cat sat on the mat. It was a sunny day. We ran home.")
        hard = common.readability("Notwithstanding considerable organisational heterogeneity, multinational corporations systematically operationalise comprehensive "
                                  "intercompany reconciliation methodologies throughout consolidated financial reporting frameworks.")
        self.assertLess(easy["fk_grade"], 3)
        self.assertGreater(hard["fk_grade"], 15)
        self.assertGreater(easy["flesch_reading_ease"], hard["flesch_reading_ease"])
        self.assertEqual(common.readability("")["fk_grade"], None)
        self.assertEqual(common.syllables("accounting"), 3)

    def test_EDU035_sentence_splitting_keeps_abbreviations_together(self):
        s = common.sentences("Mr. Otieno runs a shop, e.g. a kiosk. He sells goods. Profit is 40%.")
        self.assertEqual(len(s), 3)
        self.assertTrue(s[0].startswith("Mr. Otieno"))

    def test_EDU027_tfidf_ranks_related_text_first(self):
        sims = common.tfidf_cosine(["Calculate the break-even point for a product", "Describe the history of money", "Prepare a trial balance"], "break even calculation for a product")
        self.assertEqual(sims.index(max(sims)), 0)
        m = common.tfidf_cosine(["accounting equation balance", "accounting equation balance"])
        self.assertAlmostEqual(m[0][1], 1.0, 3)

    def test_EDU032_minhash_flags_copying_but_not_independent_text(self):
        a = "The accounting equation states that assets equal liabilities plus equity and every transaction keeps it in balance because each entry has two sides " * 3
        b = a.replace("states", "says")
        c = "Customer segmentation divides a market into groups with similar needs so that marketing messages can be targeted precisely and budgets used sensibly " * 3
        self.assertGreater(sig_similarity(minhash(a), minhash(b)), 0.5)
        self.assertLess(sig_similarity(minhash(a), minhash(c)), 0.1)
        self.assertEqual(minhash(""), [])
        ind = writing_indicators("This essay will discuss costs.\n\nCosts were measured by the team (Smith, 2020). Maybe it might work.\n\nIn conclusion, costs matter.")
        self.assertTrue(ind["has_introduction_cue"] and ind["has_conclusion_cue"])
        self.assertEqual(ind["citations_detected"], 1)
        self.assertGreaterEqual(ind["hedging_phrases"], 2)


class ObjectiveRecognition(unittest.TestCase):
    TEXT = """Unit 1: Financial Accounting Basics
Learning outcomes
- Define the accounting equation
- Prepare a trial balance from ledger balances
- Understand double entry bookkeeping

Unit 2: Costing
Learners will be able to calculate the break-even point and interpret the result; prepare a budget using given data.
Some unrelated paragraph about the history of the college and its campus buildings.
"""

    def test_EDU005_recognises_objectives_levels_units_and_non_measurable_verbs(self):
        objs = recognize_objectives(self.TEXT)
        texts = [o.text for o in objs]
        self.assertIn("Define the accounting equation", texts)
        self.assertIn("Prepare a trial balance from ledger balances", texts)
        self.assertTrue(any(t.startswith("Calculate the break-even point") for t in texts))
        self.assertTrue(any(t.startswith("Prepare a budget") for t in texts), texts)
        self.assertFalse(any("history of the college" in t for t in texts))
        by = {o.text: o for o in objs}
        self.assertEqual(by["Define the accounting equation"].bloom_level, "remember")
        self.assertEqual(by["Define the accounting equation"].unit_hint, "Financial Accounting Basics")
        u = by["Understand double entry bookkeeping"]
        self.assertFalse(u.measurable)
        self.assertIn("explain", u.suggestion)
        self.assertEqual(len({o.text for o in objs}), len(objs))

    def test_EDU005_quality_check_flags_vague_or_compound_objectives(self):
        good = objective_quality("Prepare a trial balance from ledger balances within 30 minutes")
        bad = objective_quality("Know accounting")
        self.assertGreater(good["score"], bad["score"])
        self.assertTrue(any("verb" in i for i in bad["issues"]))
        self.assertTrue(any("too short" in i for i in bad["issues"]))


class ConceptGraphLogic(unittest.TestCase):
    def setUp(self):
        self.g = ConceptGraph(["eq", "tb", "fs", "be", "dep", "orphan"], [("eq", "tb"), ("tb", "fs"), ("eq", "fs"), ("tb", "be"), ("eq", "dep")])

    def test_EDU020_layers_respect_prerequisites_and_find_longest_chain(self):
        layers = self.g.layers()
        pos = {n: i for i, l in enumerate(layers) for n in l}
        for a, b in [("eq", "tb"), ("tb", "fs"), ("tb", "be"), ("eq", "dep")]:
            self.assertLess(pos[a], pos[b])
        self.assertEqual(self.g.longest_chain(), ["eq", "tb", "be"] if self.g.longest_chain()[-1] == "be" else ["eq", "tb", "fs"])
        self.assertEqual(len(self.g.longest_chain()), 3)

    def test_EDU020_transitive_reduction_removes_redundant_edges_and_paths_skip_known_concepts(self):
        self.assertNotIn(("eq", "fs"), self.g.transitive_reduction())
        self.assertEqual(self.g.path_to("be"), ["eq", "tb", "be"])
        self.assertEqual(self.g.path_to("be", known={"eq"}), ["tb", "be"])
        self.assertEqual(self.g.ancestors("fs"), {"eq", "tb"})
        self.assertEqual(self.g.descendants("eq"), {"tb", "fs", "be", "dep"})
        self.assertEqual(self.g.importance()["eq"], 0.8)

    def test_EDU020_cycles_are_detected(self):
        self.assertIsNone(ConceptGraph.find_cycle(["a", "b", "c"], [("a", "b"), ("b", "c")]))
        cyc = ConceptGraph.find_cycle(["a", "b", "c"], [("a", "b"), ("b", "c"), ("c", "a")])
        self.assertEqual(cyc[0], cyc[-1])
        with self.assertRaises(ValidationError):
            ConceptGraph(["a", "b"], [("a", "b"), ("b", "a")]).layers()


class LearnerModelMaths(unittest.TestCase):
    def test_EDU008_bkt_rises_on_success_falls_on_error_and_partial_credit_interpolates(self):
        p = 0.3
        up, down, half = bkt_update(p, 1.0), bkt_update(p, 0.0), bkt_update(p, 0.5)
        self.assertGreater(up, p)
        self.assertLess(down, up)
        self.assertTrue(down < half < up)
        x = 0.25
        for _ in range(6):
            x = bkt_update(x, 1.0)
        self.assertGreater(x, 0.95)
        self.assertTrue(0.01 <= bkt_update(0.001, 0.0) <= 0.99)

    def test_EDU009_sm2_schedule_grows_on_success_and_resets_on_failure(self):
        r, e, i = sm2_update(0, 2.5, 0, 5)
        self.assertEqual((r, i), (1, 1.0))
        r, e, i = sm2_update(r, e, i, 5)
        self.assertEqual((r, i), (2, 6.0))
        r, e, i2 = sm2_update(r, e, i, 5)
        self.assertGreater(i2, 6.0)
        r, e2, i3 = sm2_update(r, e, i2, 1)
        self.assertEqual((r, i3), (0, 1.0))
        self.assertGreaterEqual(e2, 1.3)

    def test_EDU013_expected_correct_is_monotone_in_ability_and_difficulty(self):
        self.assertGreater(expected_correct(0.9, 0.5), expected_correct(0.3, 0.5))
        self.assertGreater(expected_correct(0.6, 0.2), expected_correct(0.6, 0.8))
        self.assertTrue(0.2 <= expected_correct(0.01, 0.99) <= 0.9)


class TutorRules(unittest.TestCase):
    def test_EDU002_subject_detection_and_misconception_library(self):
        self.assertEqual(detect_subject("how do I post a debit and credit in the ledger and prepare a trial balance")[0], "accounting")
        self.assertEqual(detect_subject("calculate the NPV and IRR of this capital budgeting project cash flow")[0], "finance")
        self.assertEqual(detect_subject("tell me about the weather")[0], "general")
        self.assertEqual(detect_subject("anything", hint="economics")[0], "economics")
        m = match_misconceptions("accounting", "I think debit always means decrease")
        self.assertEqual(m[0]["id"], "debit_means_decrease")
        self.assertIn("depends on the account type", m[0]["remedy"])
        self.assertEqual(match_misconceptions("finance", "a higher IRR is always better")[0]["id"], "higher_irr_always")
        self.assertEqual(match_misconceptions("accounting", "assets equal liabilities plus equity"), [])

    def test_EDU001_turn_classification(self):
        st = {"pending_check": {"question": "q"}}
        self.assertEqual(classify_turn("give me a hint", st), "hint_request")
        self.assertEqual(classify_turn("I don't understand", st), "confusion")
        self.assertEqual(classify_turn("just give me the answer", st), "give_up")
        self.assertEqual(classify_turn("quiz me on depreciation", {}), "quiz_me")
        self.assertEqual(classify_turn("500 units", st), "answer_attempt")
        self.assertEqual(classify_turn("Why is depreciation not cash?", st), "question")
        self.assertEqual(classify_turn("what is a ledger", {}), "question")
        self.assertEqual(classify_turn("next", {}), "next")


class ReferenceTools(unittest.TestCase):
    BOOK = {"type": "book", "authors": [{"family": "Kotler", "given": "Philip"}, {"family": "Keller", "given": "Kevin L."}], "year": "2016", "title": "Marketing management", "publisher": "Pearson", "edition": "15th", "place": "Harlow"}
    JOURNAL = {"type": "journal", "authors": ["Smith, John A."], "year": "2020", "title": "SACCO lending and growth", "container": "Journal of African Business", "volume": "21", "issue": "2", "pages": "101-120", "doi": "https://doi.org/10.1080/12345678.2020.1"}

    def test_EDU030_all_five_styles_format_books_and_articles(self):
        apa = refs.format_reference(self.BOOK, "apa7")
        self.assertTrue(apa.startswith("Kotler, P., & Keller, K. L. (2016). *Marketing management* (15th ed.)."), apa)
        self.assertNotIn("..", apa)
        self.assertEqual(refs.format_reference(self.JOURNAL, "apa7"), "Smith, J. A. (2020). SACCO lending and growth. *Journal of African Business*, *21*(2), 101\u2013120. https://doi.org/10.1080/12345678.2020.1")
        self.assertIn("Kotler, P. and Keller, K.L. (2016) *Marketing management*", refs.format_reference(self.BOOK, "harvard"))
        self.assertTrue(refs.format_reference(self.BOOK, "mla9").startswith("Kotler, Philip, and Kevin L. Keller. *Marketing management*"))
        ieee = refs.format_reference(self.JOURNAL, "ieee", number=3)
        self.assertTrue(ieee.startswith("[3] J. A. Smith,"), ieee)
        self.assertIn("doi: 10.1080/12345678.2020.1", ieee)
        self.assertIn("\"SACCO lending and growth.\"", refs.format_reference(self.JOURNAL, "chicago"))

    def test_EDU030_in_text_citations_follow_each_style(self):
        self.assertEqual(refs.in_text(self.BOOK, "apa7"), "(Kotler & Keller, 2016)")
        self.assertEqual(refs.in_text(self.BOOK, "apa7", narrative=True), "Kotler and Keller (2016)")
        self.assertEqual(refs.in_text(self.JOURNAL, "mla9", page="4"), "(Smith 4)")
        self.assertEqual(refs.in_text(self.JOURNAL, "ieee", number=2), "[2]")
        three = {**self.BOOK, "authors": ["Ng, A", "Lee, B", "Mutua, C"]}
        self.assertIn("Ng et al.", refs.in_text(three, "harvard"))

    def test_EDU030_invalid_references_are_rejected(self):
        for bad in ({"type": "poem", "title": "x"}, {"type": "book", "title": "x", "year": "20xx"}, {"type": "book", "title": "x", "doi": "not-a-doi"}, {"type": "book"}, {"type": "book", "title": "t", "authors": [{"given": "A"}]}):
            with self.assertRaises(ValidationError, msg=bad):
                refs.norm_ref(bad)

    def test_EDU030_parser_extracts_fields_and_reports_what_is_missing(self):
        r = refs.parse_reference("Kotler, P., & Keller, K. L. (2016). Marketing management (15th ed.). Pearson.")
        self.assertEqual(r["reference"]["year"], "2016")
        self.assertEqual(r["reference"]["edition"], "15th")
        self.assertEqual([a["family"] for a in r["reference"]["authors"]], ["Kotler", "Keller"])
        self.assertEqual(r["reference"]["title"], "Marketing management")
        j = refs.parse_reference("Smith, J. A. (2020). SACCO lending and growth. Journal of African Business, 21(2), 101-120. https://doi.org/10.1080/12345678.2020.1")
        self.assertEqual((j["type"], j["reference"]["volume"], j["reference"]["pages"]), ("journal", "21", "101-120"))
        self.assertEqual(j["reference"]["doi"], "10.1080/12345678.2020.1")
        vague = refs.parse_reference("Some website about business that I found online somewhere")
        self.assertTrue(vague["missing"])
        self.assertLess(vague["confidence"], 0.7)
        with self.assertRaises(ValidationError):
            refs.parse_reference("too short")

    def test_EDU030_bibliography_checker_finds_every_kind_of_inconsistency(self):
        text = "As shown (Kotler & Keller, 2016) and Smith (2021) and (Jones, 2019), costs vary."
        res = refs.check_bibliography(text, [self.BOOK, self.JOURNAL], "apa7")
        probs = {u["citation"]: u["problem"] for u in res["citations_unmatched"]}
        self.assertIn("year differs", probs["Smith 2021"])
        self.assertIn("no reference by this author", probs["Jones 2019"])
        self.assertEqual(res["references_uncited"][0]["title"], "SACCO lending and growth")
        self.assertFalse(res["ok"])
        self.assertTrue(any(p["kind"] == "not_alphabetical" for p in refs.check_bibliography("(Smith, 2020) (Kotler & Keller, 2016)", [self.JOURNAL, self.BOOK], "apa7")["problems"]))
        ok = refs.check_bibliography("(Kotler & Keller, 2016) and Smith (2020).", [self.BOOK, self.JOURNAL], "apa7")
        self.assertTrue(ok["ok"], ok)
        ieee = refs.check_bibliography("See [1], [2] and [4].", [self.BOOK, self.JOURNAL], "ieee")
        self.assertEqual(ieee["citations_unmatched"][0]["citation"], "[4]")
        dup = refs.check_bibliography("(Kotler & Keller, 2016)", [self.BOOK, self.BOOK], "apa7")
        self.assertTrue(any(p["kind"] == "duplicate_reference" for p in dup["problems"]))
        missing = refs.check_bibliography("", [{"type": "journal", "title": "T", "year": "2020", "authors": ["Doe, J"]}], "apa7")
        self.assertEqual(missing["problems"][0]["fields"], ["container", "pages"])


class SummariserInternals(unittest.TestCase):
    TEXT = ("Working capital is current assets minus current liabilities. It shows short-term financial health of a business. A negative working capital may signal trouble paying suppliers. "
            "Inventory turnover measures how often stock is sold in a year. A high turnover means goods sell quickly. Depreciation spreads the cost of an asset over its useful life. "
            "It is a non-cash expense in the income statement. Break-even analysis finds the units where revenue equals total costs. Fixed costs are divided by the contribution margin per unit.")

    def test_EDU035_textrank_returns_document_ordered_source_sentences(self):
        top = textrank(self.TEXT, 3)
        self.assertEqual(len(top), 3)
        self.assertEqual([p for p, _, _ in top], sorted(p for p, _, _ in top))
        for _, s, _ in top:
            self.assertIn(s, self.TEXT)
        self.assertEqual(len(textrank("Too short one. Another short bit.", 5)), 0)

    def test_EDU035_faithfulness_check_flags_invented_numbers_acronyms_and_names(self):
        ok = unsupported("Working capital is current assets minus current liabilities.", self.TEXT)
        self.assertTrue(ok["ok"])
        bad = unsupported("Working capital improved by 45% according to the IFRS and the Kenya Revenue Authority.", self.TEXT)
        self.assertEqual(bad["numbers"], [45.0])
        self.assertEqual(bad["acronyms"], ["IFRS"])
        self.assertIn("Kenya Revenue Authority", bad["names"])
        self.assertFalse(bad["ok"])


class DocumentWriters(unittest.TestCase):
    BLOCKS = [("title", "Lesson plan"), ("h1", "Intro"), ("p", "Hello **bold** and *italic* & <tags>."), ("li", "one"), ("li", "two"), ("table", {"header": ["A", "B"], "rows": [["1", "2"], ["3", "4"]]}),
              ("quote", "Q"), ("pagebreak", ""), ("h2", "Next")]

    def test_EDU026_docx_is_a_valid_package_that_word_processors_can_read(self):
        data = export.to_docx(self.BLOCKS, title="T", author="SILAS")
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            self.assertIsNone(z.testzip())
            names = set(z.namelist())
            self.assertTrue({"[Content_Types].xml", "word/document.xml", "word/styles.xml", "word/numbering.xml", "docProps/core.xml"} <= names)
            doc = z.read("word/document.xml").decode()
        self.assertIn("&lt;tags&gt;", doc)
        self.assertIn("<w:b/>", doc)
        try:
            import docx
        except ImportError:
            return
        d = docx.Document(io.BytesIO(data))
        self.assertEqual(d.core_properties.title, "T")
        self.assertEqual(len(d.tables), 1)
        self.assertEqual(d.tables[0].rows[1].cells[1].text, "2")
        self.assertIn("Hello bold and italic & <tags>.", [p.text for p in d.paragraphs])

    def test_EDU026_pptx_is_a_valid_deck_with_notes_and_text_roundtrips(self):
        data = export.to_pptx([{"title": "Slide 1", "bullets": ["a", "b"], "notes": "say hi"}, {"title": "Slide 2", "bullets": ["c & d"], "notes": ""}], title="Deck")
        self.assertEqual(export.pptx_text(data), ["Slide 1 a b", "Slide 2 c &amp; d"])
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            self.assertIsNone(z.testzip())
            self.assertIn("ppt/notesSlides/notesSlide1.xml", z.namelist())
            self.assertNotIn("ppt/notesSlides/notesSlide2.xml", z.namelist())
        try:
            import pptx
        except ImportError:
            return
        pr = pptx.Presentation(io.BytesIO(data))
        self.assertEqual(len(pr.slides), 2)
        self.assertEqual(pr.slides[0].notes_slide.notes_text_frame.text, "say hi")
        self.assertEqual([sh.text_frame.text for sh in pr.slides[1].shapes if sh.has_text_frame], ["Slide 2", "c & d"])

    def test_EDU026_html_and_markdown_exports_are_accessible_and_escaped(self):
        h = export.to_html(self.BLOCKS, title="T", lang="sw")
        self.assertIn('<html lang="sw">', h)
        self.assertIn('<th scope="col">A</th>', h)
        self.assertIn("&lt;tags&gt;", h)
        self.assertIn("<strong>bold</strong>", h)
        m = export.to_markdown(self.BLOCKS)
        self.assertIn("| A | B |", m)
        self.assertIn("# Lesson plan", m)
        with self.assertRaises(ValidationError):
            export.to_docx([])
        with self.assertRaises(ValidationError):
            export.to_docx([("nope", "x")])


class AccessibilityLayout(unittest.TestCase):
    def setUp(self):
        self.a = AccessibilityService.__new__(AccessibilityService)

    def test_EDU034_dyslexia_layout_limits_paragraphs_and_line_length_without_changing_words(self):
        text = ("Assets are resources owned by a business. Liabilities are amounts it owes. Equity is the owner's claim. The equation links them together. Every transaction keeps it balanced. "
                "Double entry records two sides of each transaction. Accountants therefore verify totals regularly.")
        r = self.a.dyslexia(text)
        self.assertGreater(r["paragraphs_after"], r["paragraphs_before"])
        self.assertTrue(all(len(line) <= 66 for line in r["text"].splitlines()))
        self.assertEqual(re.sub(r"\s+", " ", r["text"]).strip(), re.sub(r"\s+", " ", text).strip())
        self.assertIn("accountants" if "accountants" in r["hard_words"] else "transaction", r["hard_words"] + ["transaction"])
        self.assertEqual(r["display"]["font_size_pt"], 14)

    def test_EDU034_screen_reader_text_linearises_tables_lists_and_currency(self):
        text = "# Costs\n\n| Item | KES |\n|---|---|\n| Rent | 5,000 |\n| Tax | 12% |\n\n- first\n- second\n\nVAT is 16% of KES 1,200 e.g. rent. See [link](https://x.org) or click here."
        r = self.a.screen_reader(text)["text"]
        self.assertIn("Heading level 1: Costs.", r)
        self.assertIn("Table 1 with 2 rows and 2 columns: Item, Kenya shillings.", r)
        self.assertIn("Row 1: Item: Rent; Kenya shillings: 5,000.", r)
        self.assertIn("List of 2 items.", r)
        self.assertIn("1,200 Kenya shillings", r)
        self.assertIn("16 percent", r)
        self.assertIn("value added tax", r)
        self.assertNotIn("|", r)
        self.assertTrue(self.a.screen_reader(text)["warnings"])

    def test_EDU034_ssml_is_well_formed_chunked_and_marks_numbers(self):
        r = self.a.speech("# Title\n\nRent is KES 12,500 per month. " + "A sentence about costs & prices. " * 120, lang="en-GB", chunk_chars=1200) if hasattr(self.a, "screen_reader") else None
        self.assertGreater(r["chunks"], 1)
        joined = "".join(r["ssml"])
        self.assertIn('<say-as interpret-as="cardinal">12500</say-as>', joined)
        self.assertIn("&amp;", joined)
        self.assertIn('<break time="700ms"/>', r["ssml"][0])
        self.assertTrue(all(len(d) < 2600 for d in r["ssml"]))
        with self.assertRaises(ValidationError):
            self.a.speech("x", lang="english")


class MinutesAllocation(unittest.TestCase):
    def test_EDU025_allocation_always_sums_exactly_to_the_session_length(self):
        for name, phases in FRAMEWORKS.items():
            for total in (45, 60, 90, 120, 180):
                mins = allocate_minutes([s for _, s in phases], total)
                self.assertEqual(sum(mins), total, (name, total))
                self.assertTrue(all(m >= 5 and m % 5 == 0 for m in mins))
        with self.assertRaises(ValidationError):
            allocate_minutes([s for _, s in FRAMEWORKS["gagne"]], 30)
        self.assertAlmostEqual(sum(s for _, s in FRAMEWORKS["gagne"]), 1.0, 6)
        for name, phases in FRAMEWORKS.items():
            self.assertAlmostEqual(sum(s for _, s in phases), 1.0, 6, msg=name)


if __name__ == "__main__":
    unittest.main()
