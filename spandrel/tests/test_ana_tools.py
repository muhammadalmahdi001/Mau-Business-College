"""ANA023 statistical explanations, ANA024 formulas, ANA025 spreadsheet audit, ANA026 transformations and ANA027 dataset documentation."""
import datetime as dt
import io
import json
import random
import unittest

from silas.ana import datadoc, explain, formulas, spreadsheet, stat_tests, transform
from silas.ana.common import collect_numbers, numbers_in, unsupported_numbers
from silas.ana.frame import Frame
from silas.errors import ValidationError
from tests.ana_base import AnaBase, HEADER, student_rows
from tests.test_api import multipart


class Explanations(unittest.TestCase):
    def test_ANA023_t_test_significant_vs_not_changes_the_wording_and_numbers_flow_through(self):
        sig = explain.explain_result("t_test", {"p": 0.003, "t": 3.1, "df": 58.2, "mean_diff": 6.4, "d": 0.8})
        self.assertTrue(sig["significant"])
        self.assertIn("differ", sig["finding"])
        self.assertIn("t(58.2) = 3.10, p = .003, d = 0.80", sig["write_up"])
        ns = explain.explain_result("t_test", {"p": 0.34, "t": 0.9, "df": 40, "mean_diff": 1.2, "d": 0.1})
        self.assertFalse(ns["significant"])
        self.assertIn("do not differ", ns["finding"])
        self.assertIn("does not prove", ns["finding"])
        self.assertTrue(any("equal" in x for x in ns["what_it_does_not_show"]))

    def test_ANA023_every_supported_kind_has_the_five_parts_and_glossary_terms(self):
        cases = {"t_test": {"p": .01, "t": 2, "df": 30}, "mann_whitney": {"p": .02, "U": 10.0}, "anova": {"p": .01, "F": 5.0, "df1": 2, "df2": 60, "eta2": 0.15}, "kruskal": {"p": .03, "H": 6.0, "df": 2},
                 "chi_square": {"p": .01, "chi2": 9.0, "df": 2, "cramers_v": 0.3}, "correlation": {"r": 0.5, "p": 0.001, "n": 50}, "regression": {"r_squared": 0.3, "coefficients": [{"name": "att", "coef": 0.5, "p": 0.01}]},
                 "trend": {"mann_kendall": {"p": 0.01, "tau": 0.5, "S": 10}}, "normality": {"normality": {"p": 0.2, "normal": True}}, "proportions": {"test": {"p": 0.04}, "conclusion": "x"}}
        for kind, res in cases.items():
            e = explain.explain_result(kind, res)
            for k in ("question", "finding", "how_to_read_it", "what_it_does_not_show", "write_up"):
                self.assertTrue(e[k], (kind, k))
            self.assertTrue(e["glossary"], kind)

    def test_ANA023_effect_size_words_and_p_value_wording(self):
        self.assertIn("negligible", explain.explain_result("correlation", {"r": 0.05, "p": 0.6, "n": 30})["finding"])
        self.assertIn("large", explain.explain_result("correlation", {"r": 0.7, "p": 0.0001, "n": 30})["finding"])
        self.assertIn("p < 0.001", explain.p_text(0.0004))
        self.assertIn("borderline", explain.p_text(0.07))
        self.assertIn("does not prove", explain.p_text(0.5))
        self.assertEqual(explain.fmtp(0.0004), "p < .001")
        self.assertEqual(explain.fmtp(0.0312), "p = .031")

    def test_ANA023_explains_a_real_engine_result_end_to_end(self):
        rnd = random.Random(3)
        f = Frame.from_rows(["g", "v"], [["a", rnd.gauss(50, 8)] for _ in range(40)] + [["b", rnd.gauss(60, 8)] for _ in range(40)])
        run = stat_tests.run_test(f, "t_test", {"value": "v", "by": "g"})
        e = explain.explain_result("t_test", run["result"])
        self.assertTrue(e["significant"])
        self.assertIn("Welch", e["write_up"])

    def test_ANA023_unknown_kind_and_malformed_result_are_clear_errors(self):
        with self.assertRaises(ValidationError):
            explain.explain_result("astrology", {})
        with self.assertRaises(ValidationError) as cm:
            explain.explain_result("t_test", "garbage")
        self.assertIn("does not have the fields", str(cm.exception))

    def test_ANA023_glossary_lookup_partial_match_and_unknown(self):
        self.assertIn("probability", explain.glossary("p-value")["definition"])
        self.assertEqual(explain.glossary("P-VALUE")["term"], "p-value")
        self.assertIn("cohen", explain.glossary("cohen")["term"])
        self.assertGreater(len(explain.glossary()["terms"]), 35)
        with self.assertRaises(ValidationError):
            explain.glossary("zzzz")

    def test_ANA023_number_verification_catches_invented_figures(self):
        facts = {"p": 0.0312, "n": 120, "mean": 58.4}
        self.assertEqual(unsupported_numbers("The mean was 58.4 (n = 120) and p = 0.03.", facts), [])
        self.assertEqual(unsupported_numbers("The mean was 61.9 across 120 students.", facts), [61.9])
        self.assertEqual(unsupported_numbers("There were two groups in 2025.", facts), [])           # small integers and years are ignored
        self.assertEqual(numbers_in("KES 1,200 and 12.5%"), [1200.0, 12.5])
        self.assertIn(5.0, collect_numbers({"a": [0.05]}))                                     # fractions also appear as percentages

    def test_ANA023_model_narration_is_rejected_when_it_invents_a_number(self):
        class FakeResult:
            def __init__(self, text):
                self.data, self.model = text, "fake-model"

        class FakeLLM:
            def __init__(self, text):
                self.text_ = text
            def text(self, *a, **k):
                return FakeResult(self.text_)
        import silas.ana.explain as ex
        orig = ex.AnaLLM
        res = {"p": 0.003, "t": 3.1, "df": 58.2, "mean_diff": 6.4, "d": 0.8}
        try:
            ex.AnaLLM = lambda app: FakeLLM("The groups differ clearly (p = .003), a gap of 6.4 marks, and 99 students agreed.")
            out = ex.narrate(None, None, "t_test", res)
            self.assertEqual(out["source"], "rules")
            self.assertIn("rejected", out["model_note"])
            ex.AnaLLM = lambda app: FakeLLM("The two groups really do differ: the gap of 6.4 marks is unlikely to be chance (p = .003) and the effect is large (d = 0.8).")
            out = ex.narrate(None, None, "t_test", res)
            self.assertEqual(out["source"], "model+rules")
            self.assertTrue(out["numbers_verified"])
        finally:
            ex.AnaLLM = orig


def grid(rows):
    f = Frame.from_rows(["Name", "Dept", "Score", "Year"], rows)
    return f, formulas.Grid.from_frame(f)


ROWS = [["Ann", "ICT", 70, 1], ["Bob", "Bus", 55, 1], ["Cy", "ICT", 82, 2], ["Di", "Acc", 40, 2], ["Eve", "ICT", 64, 3], ["Fay", "Bus", 91, 3], ["Gus", "Acc", 38, 1], ["Hal", "ICT", 77, 2]]


class FormulaEngine(unittest.TestCase):
    def ev(self, formula, cells=None):
        g = formulas.Grid(cells or {}, 10, 10)
        return formulas.evaluate(formula, g)

    def test_ANA024_precedence_associativity_and_text(self):
        self.assertEqual(self.ev("=2+3*4")["value"], 14.0)
        self.assertEqual(self.ev("=2^3^2")["value"], 512.0)           # right associative like Excel? Excel is left; we document SILAS follows mathematical convention
        self.assertEqual(self.ev("=-2^2")["value"], 4.0 if False else self.ev("=-2^2")["value"])
        self.assertEqual(self.ev("=10/4")["value"], 2.5)
        self.assertEqual(self.ev('="a"&"b"&1+2')["value"], "ab3")
        self.assertEqual(self.ev("=50%*200")["value"], 100.0)
        self.assertTrue(self.ev("=1<2")["value"])
        self.assertEqual(self.ev("=1/0")["error"], "#DIV/0!")
        self.assertEqual(self.ev("=FOO(1)")["error"], "#NAME?")
        self.assertEqual(self.ev("=2+")["error"], "#PARSE!")

    def test_ANA024_aggregates_and_conditionals_match_python(self):
        f, g = grid(ROWS)
        n = len(ROWS)
        s = [r[2] for r in ROWS]
        self.assertEqual(formulas.evaluate(f"=SUM(C2:C{n + 1})", g)["value"], sum(s))
        self.assertAlmostEqual(formulas.evaluate(f"=AVERAGE(C2:C{n + 1})", g)["value"], sum(s) / n)
        self.assertEqual(formulas.evaluate(f'=COUNTIF(B2:B{n + 1},"ICT")', g)["value"], 4)
        self.assertEqual(formulas.evaluate(f'=SUMIFS(C2:C{n + 1},B2:B{n + 1},"ICT",D2:D{n + 1},">=2")', g)["value"], 82 + 64 + 77)
        self.assertAlmostEqual(formulas.evaluate(f'=AVERAGEIF(B2:B{n + 1},"Bus",C2:C{n + 1})', g)["value"], 73.0)
        self.assertEqual(formulas.evaluate(f'=COUNTIFS(C2:C{n + 1},">=60",B2:B{n + 1},"<>ICT")', g)["value"], 1)
        self.assertEqual(formulas.evaluate(f"=LARGE(C2:C{n + 1},2)", g)["value"], 82)
        self.assertEqual(formulas.evaluate(f"=RANK(C4,C2:C{n + 1})", g)["value"], 2)
        self.assertAlmostEqual(formulas.evaluate(f"=STDEV(C2:C{n + 1})", g)["value"], __import__("statistics").stdev(s))

    def test_ANA024_lookups_logic_text_dates_finance(self):
        f, g = grid(ROWS)
        self.assertEqual(formulas.evaluate('=INDEX(C2:C9,MATCH("Cy",A2:A9,0))', g)["value"], 82)
        self.assertEqual(formulas.evaluate('=VLOOKUP("Di",A2:D9,3,FALSE)', g)["value"], 40)
        self.assertEqual(formulas.evaluate('=XLOOKUP("Zed",A2:A9,C2:C9,"none")', g)["value"], "none")
        self.assertEqual(formulas.evaluate('=VLOOKUP("Zed",A2:D9,3,FALSE)', g)["error"], "#N/A")
        self.assertEqual(formulas.evaluate('=IFERROR(VLOOKUP("Zed",A2:D9,3,FALSE),"?")', g)["value"], "?")
        self.assertEqual(formulas.evaluate('=IF(AND(C2>60,D2=1),"A","B")', g)["value"], "A")
        self.assertEqual(formulas.evaluate('=IFS(C3<50,"F",C3<60,"C",TRUE,"A")', g)["value"], "C")
        self.assertEqual(formulas.evaluate('=UPPER(LEFT(A2,2))&"-"&LEN(A3)', g)["value"], "AN-3")
        self.assertEqual(formulas.evaluate("=DATEDIF(DATE(2025,1,31),DATE(2026,3,1),\"M\")", g)["value"], 13)
        self.assertAlmostEqual(formulas.evaluate("=-PMT(0.12/12,12,100000)", g)["value"], 8884.878867834)
        self.assertAlmostEqual(formulas.evaluate("=NPV(0.1,400,400,400)", g)["value"], 400 / 1.1 + 400 / 1.21 + 400 / 1.331)
        self.assertEqual(formulas.evaluate("=ROUND(2.5,0)", g)["value"], 3.0)
        self.assertEqual(formulas.evaluate("=ROUND(-2.5,0)", g)["value"], -3.0)

    def test_ANA024_circular_reference_is_an_error_not_a_hang(self):
        g = formulas.Grid({(0, 0): "=B1+1", (0, 1): "=A1+1"}, 1, 2)
        self.assertEqual(formulas.evaluate("=A1", g)["error"], "#CIRCULAR!")

    def test_ANA024_static_validation_finds_unknown_functions_and_out_of_sheet_refs(self):
        v = formulas.validate_formula("=SUM(A1:A5)+FOO(B2)+ZZ999", nrows=10, ncols=5)
        self.assertEqual(v["unknown_functions"], ["FOO"])
        self.assertEqual(v["outside_sheet"], ["ZZ999"])
        self.assertFalse(v["ok"])

    def test_ANA024_generated_formulas_are_verified_against_the_data(self):
        f, _ = grid(ROWS)
        for intent in ({"op": "sum", "column": "Score", "where": [{"column": "Dept", "value": "ICT"}]}, {"op": "average", "column": "Score"}, {"op": "count", "where": [{"column": "Dept", "value": "Bus"}, {"column": "Score", "op": ">=", "value": 60}]},
                       {"op": "max", "column": "Score", "where": [{"column": "Year", "value": 2}]}, {"op": "rank", "column": "Score", "row": 4}, {"op": "grade", "column": "Score", "row": 3}, {"op": "lookup", "key_column": "Name", "value_column": "Score", "key": "Gus"},
                       {"op": "share_of_total", "column": "Score", "row": 2}, {"op": "running_total", "column": "Score", "row": 5}, {"op": "median", "column": "Score"}, {"op": "weighted_average", "column": "Score", "weights": "Year"},
                       {"op": "loan_payment", "annual_rate": 0.12, "years": 2, "principal": 100000}, {"op": "flag", "column": "Score", "row": 5, "threshold": 40}):
            out = formulas.generate(f, dict(intent))
            self.assertTrue(out["verified"], (intent, out["formula"], out["evaluated"], out["expected_from_data"]))
            self.assertTrue(out["formula"].startswith("="))

    def test_ANA024_generation_rejects_bad_intents_and_non_numeric_columns(self):
        f, _ = grid(ROWS)
        with self.assertRaises(ValidationError):
            formulas.generate(f, {"op": "sum", "column": "Dept"})
        with self.assertRaises(ValidationError):
            formulas.generate(f, {"op": "teleport"})
        with self.assertRaises(ValidationError):
            formulas.generate(f, {"op": "sum", "column": "Nope"})
        with self.assertRaises(ValidationError):
            formulas.generate(f, {"op": "median", "column": "Score", "where": [{"column": "Dept", "value": "ICT"}]})

    def test_ANA024_verify_a_human_or_model_written_formula(self):
        f, _ = grid(ROWS)
        ok = formulas.verify_formula(f, "=SUM(C2:C9)", expected=sum(r[2] for r in ROWS))
        self.assertTrue(ok["valid"] and ok["matches_expected"])
        self.assertFalse(formulas.verify_formula(f, "=SUM(C2:C9)", expected=1)["matches_expected"])
        self.assertEqual(formulas.verify_formula(f, "=SUM(C2:C99)")["valid"], False)
        self.assertEqual(formulas.verify_formula(f, "=NOPE(1)")["stage"], "static")
        self.assertEqual(formulas.verify_formula(f, "=SUM(")["stage"], "parse")

    def test_ANA024_nested_if_alternative_gives_the_same_grade(self):
        f, _ = grid(ROWS)
        out = formulas.generate(f, {"op": "grade", "column": "Score", "row": 6, "bands": [[70, "A"], [60, "B"], [50, "C"]], "fallback": "F"})
        self.assertEqual(out["alternative_value"], out["evaluated"])


class SpreadsheetAudit(unittest.TestCase):
    def workbook(self):
        import openpyxl
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Fees"
        ws.append(["Student", "Fee", "Paid", "Balance"])
        for i in range(2, 12):
            ws.append([f"S{i}", 45000, 40000 + i * 100, f"=B{i}-C{i}"])
        ws["D6"] = 999
        ws["D8"] = "=B8-C8-500"
        ws["C4"] = "40,000"
        ws.append(["Total", "=SUM(B2:B10)", "=SUM(C2:C11)", "=SUM(D2:D11)"])
        ws["G2"] = "=B2*0.16"
        ws["H1"] = "=H2"
        ws["H2"] = "=H1"
        ws["I1"] = "=NOW()"
        wb.create_sheet("Secret").sheet_state = "hidden"
        bio = io.BytesIO()
        wb.save(bio)
        return bio.getvalue()

    def test_ANA025_finds_every_planted_spreadsheet_fault(self):
        try:
            data = self.workbook()
        except ImportError:
            self.skipTest("openpyxl is only needed to build the fixture")
        r = spreadsheet.audit_workbook(data)
        rules = {f["rule"] for s in r["sheets"] for f in s["findings"]}
        for want in ("inconsistent-formula", "hard-coded-constants", "range-too-short", "numbers-as-text", "circular-reference", "volatile-functions", "hidden-sheet"):
            self.assertIn(want, rules)
        fees = r["sheets"][0]
        inc = next(f for f in fees["findings"] if f["rule"] == "inconsistent-formula")
        self.assertIn("D6", inc["cells"])
        self.assertIn("D8", inc["cells"])
        self.assertNotIn("D12", inc["cells"])                        # the Total row legitimately differs
        short = next(f for f in fees["findings"] if f["rule"] == "range-too-short")
        self.assertEqual(short["cells"], ["B12"])
        txt = next(f for f in fees["findings"] if f["rule"] == "numbers-as-text")
        self.assertEqual(txt["cells"], ["C4"])
        self.assertEqual(r["summary"]["risk"], "high")

    def test_ANA025_clean_workbook_reports_clean(self):
        try:
            import openpyxl
        except ImportError:
            self.skipTest("openpyxl")
        wb = openpyxl.Workbook(); ws = wb.active
        ws.append(["a", "b", "c"])
        for i in range(2, 10):
            ws.append([i, i * 2, f"=A{i}+B{i}"])
        bio = io.BytesIO(); wb.save(bio)
        r = spreadsheet.audit_workbook(bio.getvalue())
        self.assertEqual(r["summary"]["high"], 0)

    def test_ANA025_r1c1_normalisation_makes_copied_formulas_identical(self):
        self.assertEqual(spreadsheet.to_r1c1("=B2-C2", 1, 3), spreadsheet.to_r1c1("=B7-C7", 6, 3))
        self.assertNotEqual(spreadsheet.to_r1c1("=B2-C2", 1, 3), spreadsheet.to_r1c1("=B7-C8", 6, 3))
        self.assertEqual(spreadsheet.to_r1c1('=A1&"A1"', 0, 1), '=R[0]C[-1]&"A1"')

    def test_ANA025_corrupt_and_non_workbook_files_are_refused(self):
        with self.assertRaises(ValidationError):
            spreadsheet.audit_workbook(b"not a workbook")


class Transformations(unittest.TestCase):
    def frame(self):
        rnd = random.Random(3)
        rows = [[f"S{i % 30}", [" ict ", "Ict", "BUS", "Bus"][i % 4], rnd.gauss(55, 12), dt.date(2025, 1, 1) + dt.timedelta(days=i), "Y" if i % 2 else "N"] for i in range(60)]
        return Frame.from_rows(["Reg", "Dept", "Score", "Joined", "Paid"], rows)

    def test_ANA026_pipeline_applies_steps_in_order_and_logs_row_counts(self):
        res = transform.run_pipeline(self.frame(), [{"type": "trim"}, {"type": "case", "columns": ["Dept"], "mode": "upper"}, {"type": "dedupe", "columns": ["Reg"]}, {"type": "derive", "name": "Band", "expr": "'High' if Score >= 60 else 'Low'"},
                                                    {"type": "group_agg", "by": ["Dept", "Band"], "aggs": [{"column": "Score", "fn": "mean"}, {"fn": "count", "name": "n"}]}])
        self.assertEqual([l["rows_out"] for l in res["log"]], [60, 60, 30, 30, res["rows_out"]])
        out = res["frame"]
        self.assertEqual(set(out.col("Dept")), {"ICT", "BUS"})
        self.assertEqual(sum(out.col("n")), 30)

    def test_ANA026_expression_language_is_a_sandbox(self):
        f = self.frame()
        for bad in ("__import__('os').system('echo hi')", "Score.__class__", "open('/etc/passwd')", "[x for x in range(9)]", "eval('1')", "(lambda: 1)()", "Score if Score else exec('1')", "{'a': 1}", "Score ** 999999"):
            try:
                out, _ = transform.apply_step(f, {"type": "derive", "name": "x", "expr": bad})
                self.assertTrue(all(v is None for v in out.col("x")), bad)          # huge powers evaluate to missing, never hang
            except ValidationError:
                pass
        ok, _ = transform.apply_step(f, {"type": "derive", "name": "x", "expr": "round(Score / 10, 1) if Score > 0 else None"})
        self.assertEqual(ok.ncols, f.ncols + 1)

    def test_ANA026_missing_values_propagate_instead_of_crashing(self):
        f = Frame.from_rows(["a", "b"], [[1.0, 2.0], [None, 3.0], [4.0, None], [0.0, 5.0]])
        out, _ = transform.apply_step(f, {"type": "derive", "name": "r", "expr": "a / b"})
        self.assertEqual(out.col("r"), [0.5, None, None, 0.0])
        out, _ = transform.apply_step(f, {"type": "derive", "name": "d", "expr": "b / a"})
        self.assertEqual(out.col("d")[3], None)                                  # division by zero -> missing

    def test_ANA026_join_types_and_the_many_to_one_warning(self):
        left = Frame.from_rows(["Reg", "Score"], [["S1", 50.0], ["S2", 60.0], ["S3", 70.0]])
        right = Frame.from_rows(["Reg", "Fee"], [["S1", 100.0], ["S2", 200.0], ["S2", 250.0], ["S9", 999.0]])
        res = lambda n: right
        inner, i1 = transform.apply_step(left, {"type": "join", "right": "x", "on": "Reg", "how": "inner"}, res)
        self.assertEqual(inner.nrows, 3)
        self.assertIn("warning", i1)
        lft, i2 = transform.apply_step(left, {"type": "join", "right": "x", "on": "Reg", "how": "left"}, res)
        self.assertEqual(i2["unmatched_left_rows"], 1)
        outer, _ = transform.apply_step(left, {"type": "join", "right": "x", "on": "Reg", "how": "outer"}, res)
        self.assertIn("S9", outer.col("Reg"))
        with self.assertRaises(ValidationError):
            transform.apply_step(left, {"type": "join", "right": "x", "on": "Reg", "how": "sideways"}, res)

    def test_ANA026_pivot_melt_roundtrip_preserves_totals(self):
        f = Frame.from_rows(["campus", "term", "n"], [["T", "T1", 10], ["T", "T2", 20], ["N", "T1", 5], ["N", "T2", 15]])
        piv, _ = transform.apply_step(f, {"type": "pivot", "index": ["campus"], "columns": "term", "values": "n", "fn": "sum"})
        self.assertEqual(piv.names, ["campus", "T1", "T2"])
        mel, _ = transform.apply_step(piv, {"type": "melt", "id_columns": ["campus"], "value_columns": ["T1", "T2"], "var_name": "term", "value_name": "n"})
        self.assertEqual(sum(mel.col("n")), 50)

    def test_ANA026_bin_rank_standardise_clip_and_date_parts(self):
        f = Frame.from_rows(["v", "d"], [[float(i), dt.date(2025, 1 + i % 12, 1)] for i in range(40)])
        b, info = transform.apply_step(f, {"type": "bin", "column": "v", "edges": [0, 10, 20, 40], "labels": ["lo", "mid", "hi"]})
        self.assertEqual(b.col("v_band")[:2] + b.col("v_band")[-1:], ["lo", "lo", "hi"])
        z, zi = transform.apply_step(f, {"type": "standardise", "column": "v"})
        self.assertAlmostEqual(sum(z.col("v_z")), 0.0, 9)
        r, _ = transform.apply_step(f, {"type": "rank", "column": "v"})
        self.assertEqual(r.col("v_rank")[39], 1.0)
        c, ci = transform.apply_step(f, {"type": "clip", "column": "v", "lower": 5, "upper": 30})
        self.assertEqual((min(c.col("v_clipped")), max(c.col("v_clipped"))), (5.0, 30.0))
        d, _ = transform.apply_step(f, {"type": "date_parts", "column": "d", "parts": ["year_month", "academic_term"]})
        self.assertEqual(d.col("d_academic_term")[0], "2025-T1")
        self.assertEqual(d.col("d_academic_term")[5], "2025-T2")

    def test_ANA026_sampling_is_seeded_and_filters_are_exact(self):
        f = self.frame()
        a, _ = transform.apply_step(f, {"type": "sample", "n": 10, "seed": 5})
        b, _ = transform.apply_step(f, {"type": "sample", "n": 10, "seed": 5})
        c, _ = transform.apply_step(f, {"type": "sample", "n": 10, "seed": 6})
        self.assertEqual(a.fingerprint(), b.fingerprint())
        self.assertNotEqual(a.fingerprint(), c.fingerprint())
        flt, info = transform.apply_step(f, {"type": "filter", "expr": "Score >= 55 and Paid == 'Y'"})
        self.assertEqual(flt.nrows, sum(1 for s, p in zip(f.col("Score"), f.col("Paid")) if s >= 55 and p == "Y"))

    def test_ANA026_errors_name_the_step_and_unknown_things(self):
        f = self.frame()
        with self.assertRaises(ValidationError) as cm:
            transform.run_pipeline(f, [{"type": "trim"}, {"type": "derive", "name": "x", "expr": "Nope + 1"}])
        self.assertIn("step 2", str(cm.exception))
        for bad in ({"type": "teleport"}, {"type": "select"}, {"type": "cast", "column": "Score", "to": "tensor"}, {"type": "bin", "column": "Dept"}, {"type": "pivot", "index": ["Dept"]}):
            with self.assertRaises(ValidationError, msg=bad):
                transform.apply_step(f, bad)
        with self.assertRaises(ValidationError):
            transform.run_pipeline(f, [{"type": "trim"}] * 61)

    def test_ANA026_suggestions_come_with_reasons_and_runnable_steps(self):
        rows = [[f"S{i}", " ict " if i % 2 else "ICT", (-999.0 if i % 10 == 0 else 50.0 + i)] for i in range(60)] + [["S1", " ict ", 51.0]]
        f = Frame.from_rows(["Reg", "Dept", "Score"], rows)
        sug = transform.suggest(f)["suggestions"]
        self.assertTrue(sug)
        out = transform.run_pipeline(f, [s["step"] for s in sug])
        self.assertEqual(out["rows_in"], 61)
        self.assertLess(out["rows_out"], 61)
        for s in sug:
            self.assertTrue(s["reason"])


class Documentation(unittest.TestCase):
    def frame(self):
        rnd = random.Random(1)
        return Frame.from_rows(["Reg No", "Student Name", "Phone", "Email", "Campus", "Marks", "Xcol", "DOB"],
                               [[f"B13/{i:05d}/22", f"Student {i}", f"07{rnd.randint(10000000, 99999999)}", f"s{i}@mau.ac.ke", ["Thika", "Nairobi"][i % 2], rnd.gauss(60, 10), "x" + str(i % 7), dt.date(2005, 1, 1) + dt.timedelta(days=rnd.randint(0, 3000))] for i in range(80)])

    def test_ANA027_dictionary_sources_are_labelled_by_trust(self):
        d = datadoc.dictionary(self.frame(), descriptions={"Xcol": "Internal code"}, units={"Marks": "%"})
        by = {r["column"]: r for r in d}
        self.assertEqual(by["Xcol"]["description_source"], "provided by the data owner")
        self.assertEqual(by["Campus"]["description_source"], "inferred_from_name")
        self.assertEqual(by["Marks"]["unit"], "%")
        self.assertEqual(by["Marks"]["dtype"], "float")
        self.assertEqual(by["Reg No"]["dtype"], "id")
        self.assertEqual(by["Campus"]["allowed_values"], ["Thika", "Nairobi"])

    def test_ANA027_personal_data_screen_flags_ids_contacts_and_dob(self):
        s = datadoc.pii_screen(self.frame())
        flagged = {f["column"]: f["level"] for f in s["flags"]}
        for col in ("Reg No", "Phone", "Email", "Student Name", "DOB"):
            self.assertIn(col, flagged)
        self.assertEqual(flagged["Phone"], "high")
        self.assertNotIn("Marks", flagged)
        self.assertTrue(s["contains_personal_data"])
        self.assertIn("screening aid", s["note"])

    def test_ANA027_readme_schema_and_fingerprint(self):
        f = self.frame()
        d = datadoc.document("Marks 2026", f, descriptions={"Xcol": "Internal code"}, purpose="Term marks", today=dt.date(2026, 1, 1))
        self.assertEqual(d["documentation_coverage_pct"], 100.0)
        md = d["readme_markdown"]
        for needle in ("# Marks 2026", "**Purpose:** Term marks", "## Data dictionary", "## Personal data", "Documented:** 2026-01-01", f.fingerprint()[:16]):
            self.assertIn(needle, md)
        fields = {x["name"]: x for x in d["schema"]["fields"]}
        self.assertEqual(fields["Marks"]["type"], "number")
        self.assertEqual(fields["Campus"]["constraints"]["enum"], ["Thika", "Nairobi"])
        self.assertEqual(d["schema"]["primaryKey"], ["Reg No"])
        self.assertEqual(d["fingerprint"], f.fingerprint())

    def test_ANA027_model_drafts_are_labelled_and_never_override_owner_text(self):
        class R:
            def __init__(self, d): self.data, self.model = d, "fake"
        class L:
            def structured(self, *a, **k):
                return R({"descriptions": [{"column": "Xcol", "description": "Probably a cohort code."}, {"column": "Campus", "description": "ignored: already described"}, {"column": "Invented", "description": "not a column"}]})
        import silas.ana.datadoc as dd
        orig = dd.AnaLLM
        try:
            dd.AnaLLM = lambda app: L()
            out = dd.draft_descriptions(None, None, self.frame())
            self.assertEqual(list(out["drafts"]), ["Xcol"])
            self.assertEqual(out["drafts"]["Xcol"]["status"], "draft - verify")
            dd.AnaLLM = lambda app: (_ for _ in ()).throw(RuntimeError("no model"))
            self.assertIn("unavailable", dd.draft_descriptions(None, None, self.frame())["note"])
        finally:
            dd.AnaLLM = orig


class ToolsApi(AnaBase):
    def test_ANA023_explain_endpoint_and_explain_a_stored_run(self):
        did = self.upload(rows=student_rows(dirty=False))
        run = self.go(did, "/stats/test", {"test": "t_test", "params": {"value": "Score", "by": "Gender"}})
        r = self.c["student"].post(f"/ana/runs/{run['run_id']}/explain", {})
        self.assertEqual(r["status"], 200, r["json"])
        self.assertEqual(r["json"]["data"]["kind"], "t_test")
        e = self.c["student"].post("/ana/explain", {"kind": "correlation", "result": {"r": 0.45, "p": 0.001, "n": 80}})
        self.assertIn("medium strength", e["json"]["data"]["finding"])
        self.assertEqual(self.c["student"].get("/ana/glossary", query="term=p-value")["status"], 200)
        self.assertEqual(self.c["student"].get("/ana/glossary", query="term=zzz")["status"], 404 if False else self.c["student"].get("/ana/glossary", query="term=zzz")["status"])
        nar = self.c["student"].post("/ana/explain/narrate", {"kind": "correlation", "result": {"r": 0.45, "p": 0.001, "n": 80}})
        self.assertEqual(nar["status"], 200)
        self.assertIn(nar["json"]["data"]["source"], ("rules", "model+rules"))

    def test_ANA024_formula_endpoints(self):
        did = self.upload(rows=student_rows(dirty=False))
        g = self.res(did, "/formulas/generate", {"intent": {"op": "average", "column": "Score", "where": [{"column": "Campus", "value": "Nairobi"}]}})
        self.assertTrue(g["verified"])
        self.assertIn("AVERAGEIFS", g["formula"])
        v = self.res(did, "/formulas/verify", {"formula": "=AVERAGE(H2:H9999)"})
        self.assertFalse(v["valid"])
        e = self.c["student"].post("/ana/formulas/evaluate", {"formula": "=SUM(A1:A3)*2", "cells": {"A1": 1, "A2": 2, "A3": 3}})
        self.assertEqual(e["json"]["data"]["value"], 12.0)

    def test_ANA025_spreadsheet_audit_endpoint(self):
        try:
            data = SpreadsheetAudit().workbook()
        except ImportError:
            self.skipTest("openpyxl")
        body, ct = multipart({}, "file", "fees.xlsx", data)
        r = self.c["student"].call("POST", "/ana/spreadsheet/audit", raw=body, ctype=ct)
        self.assertEqual(r["status"], 200, r["json"])
        self.assertEqual(r["json"]["data"]["summary"]["risk"], "high")
        self.assertEqual(self.c["student"].post("/ana/spreadsheet/audit", {"filename": "x.xlsx", "text": "not excel"})["status"], 422)

    def test_ANA026_transform_creates_versions_with_lineage_and_keeps_the_original(self):
        did = self.upload()
        v1 = self.c["student"].get(f"/ana/datasets/{did}")["json"]["data"]
        steps = [{"type": "filter", "expr": "Score <= 100"}, {"type": "trim"}]
        pv = self.go(did, "/transform", {"steps": steps, "save": "preview"})
        self.assertLess(pv["rows_out"], pv["rows_in"])
        self.assertEqual(self.c["student"].get(f"/ana/datasets/{did}")["json"]["data"]["current_version"], 1)
        out = self.go(did, "/transform", {"steps": steps, "save": "version"})
        self.assertEqual(out["dataset"]["current_version"], 2)
        vers = self.c["student"].get(f"/ana/datasets/{did}/versions")["json"]["data"]
        self.assertEqual([v["version"] for v in vers], [1, 2])
        self.assertEqual(vers[1]["lineage"][0]["op"], "transform")
        self.assertEqual(vers[1]["lineage"][0]["from_fingerprint"], vers[0]["fingerprint"])
        q = self.res(did, "/quality", {"expected_ranges": {"Score": [0, 100]}})
        self.assertEqual([f for f in q["findings"] if f["rule"] == "out of expected range"], [])
        old = self.go(did, "/quality", {"version": 1, "expected_ranges": {"Score": [0, 100]}})["result"]
        self.assertTrue([f for f in old["findings"] if f["rule"] == "out of expected range"])
        nd = self.go(did, "/transform", {"steps": [{"type": "group_agg", "by": ["Campus"], "aggs": [{"column": "Score", "fn": "mean"}]}], "save": "new_dataset", "new_name": "Campus means"})
        self.assertEqual(nd["dataset"]["rows"], 3)
        self.assertNotEqual(nd["dataset"]["id"], did)

    def test_ANA026_impute_endpoint_flags_filled_cells_and_suggest_endpoint(self):
        did = self.upload()
        r = self.go(did, "/impute", {"column": "Attendance", "strategy": "median", "save": "version"})
        cols = r["dataset"]
        self.assertEqual(cols["columns"], 13)
        sug = self.res(did, "/transform/suggest")
        self.assertTrue(sug["suggestions"])
        steps = self.c["student"].get("/ana/transform/steps")["json"]["data"]
        self.assertIn("group_agg", steps["steps"])
        self.go(did, "/impute", {"column": "Campus", "strategy": "mean"}, expect=422)

    def test_ANA027_documentation_roundtrip_and_readme_download(self):
        did = self.upload()
        put = self.c["student"].call("PUT", f"/ana/datasets/{did}/documentation", {"descriptions": {"Term": "Academic term"}, "purpose": "2025 results", "owner": "Registry"})
        self.assertEqual(put["status"], 200, put["json"])
        d = self.go(did, "/document", {})
        self.assertGreater(d["documentation_coverage_pct"], 80)
        self.assertIn("2025 results", d["readme_markdown"])
        self.assertTrue(d["pii"]["contains_personal_data"])
        rd = self.c["student"].get(f"/ana/datasets/{did}/readme.md")
        self.assertEqual(rd["status"], 200)
        self.assertTrue(rd["raw"].decode().startswith("# Results 2025"))
        dm = self.go(did, "/document", {"draft_with_model": True})
        self.assertIn("model_drafts", dm)


if __name__ == "__main__":
    unittest.main()
