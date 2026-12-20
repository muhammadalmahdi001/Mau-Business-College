"""ANA019 business intelligence, ANA020 finance, ANA021 academic performance and ANA022 institutional performance."""
import datetime as dt
import math
import random
import unittest

from silas.ana import academic, bi, finance, institution
from silas.ana.frame import Frame
from silas.errors import ValidationError
from tests.ana_base import AnaBase, HEADER, student_rows


def fee_frame():
    rnd = random.Random(6)
    rows = []
    for m in range(12):
        for k in range(40):
            camp = ["Thika", "Nairobi"][k % 2]
            rows.append([dt.date(2025, m + 1, 10), camp, rnd.gauss(40000, 3000) * (1.25 if (camp == "Nairobi" and m >= 6) else 1.0)])
    return Frame.from_rows(["Paid on", "Campus", "Amount"], rows)


class Bi(unittest.TestCase):
    def test_ANA019_kpi_value_target_status_previous_period_and_movement(self):
        f = fee_frame()
        k = bi.evaluate_kpi(f, {"name": "Fees", "column": "Amount", "agg": "sum", "date_column": "Paid on", "target": 18_000_000}, start=dt.date(2025, 1, 1), end=dt.date(2025, 12, 31))
        self.assertAlmostEqual(k["value"], sum(f.col("Amount")), 3)
        self.assertEqual(k["status"], "green" if k["value"] >= 18e6 else "amber" if k["value"] >= 16.2e6 else "red")
        self.assertEqual(len(k["sparkline"]["values"]), 12)
        h2 = bi.evaluate_kpi(f, {"name": "Fees", "column": "Amount", "agg": "sum", "date_column": "Paid on"}, start=dt.date(2025, 7, 1), end=dt.date(2025, 12, 31), previous=(dt.date(2025, 1, 1), dt.date(2025, 6, 30)))
        self.assertEqual(h2["movement"], "improving")
        self.assertGreater(h2["change_pct"], 10)
        worse = bi.evaluate_kpi(f, {"name": "Arrears", "column": "Amount", "agg": "sum", "date_column": "Paid on", "direction": "lower"}, start=dt.date(2025, 7, 1), end=dt.date(2025, 12, 31), previous=(dt.date(2025, 1, 1), dt.date(2025, 6, 30)))
        self.assertEqual(worse["movement"], "worsening")

    def test_ANA019_kpi_definition_validation(self):
        for bad in ({}, {"name": "x", "agg": "magic"}, {"name": "x", "agg": "sum"}, {"name": "x", "column": "a", "direction": "sideways"}):
            with self.assertRaises(ValidationError, msg=bad):
                bi.validate_kpi(bad)

    def test_ANA019_explain_change_contributions_add_up_exactly(self):
        f = fee_frame()
        e = bi.explain_change(f, {"name": "Fees", "column": "Amount", "agg": "sum"}, date_col="Paid on", period_a=(dt.date(2025, 1, 1), dt.date(2025, 6, 30)), period_b=(dt.date(2025, 7, 1), dt.date(2025, 12, 31)), by="Campus")
        self.assertTrue(e["reconciles"])
        self.assertEqual(e["segments"][0]["segment"], "Nairobi")
        self.assertAlmostEqual(sum(s["change"] for s in e["segments"]), e["change"], 3)
        self.assertGreater(e["segments"][0]["contribution_pct_of_change"], 90)

    def test_ANA019_kitagawa_rate_and_mix_effects_reconcile_for_averages(self):
        rows = [["A", 100.0]] * 80 + [["B", 50.0]] * 20 + [["A", 110.0]] * 40 + [["B", 50.0]] * 60
        ds = [dt.date(2025, 1, 5)] * 100 + [dt.date(2025, 8, 5)] * 100
        f = Frame.from_rows(["d", "seg", "v"], [[d, s, v] for d, (s, v) in zip(ds, rows)])
        e = bi.explain_change(f, {"name": "Avg", "column": "v", "agg": "mean"}, date_col="d", period_a=(dt.date(2025, 1, 1), dt.date(2025, 3, 31)), period_b=(dt.date(2025, 7, 1), dt.date(2025, 9, 30)), by="seg")
        self.assertTrue(e["reconciles"])
        self.assertLess(e["mix_effect_total"], 0)             # the shift towards low-value segment B drags the average down
        self.assertGreater(e["rate_effect_total"], 0)         # while segment A got better
        self.assertAlmostEqual(e["rate_effect_total"] + e["mix_effect_total"], e["change"], 6)

    def test_ANA019_drill_shares_sum_to_100_for_additive_kpis(self):
        d = bi.drill(fee_frame(), {"name": "Fees", "column": "Amount", "agg": "sum"}, "Campus")
        self.assertAlmostEqual(sum(s["share_pct"] for s in d["segments"]), 100.0, 6)
        self.assertEqual(d["segments"][0]["rank"], 1)
        mean = bi.drill(fee_frame(), {"name": "Avg", "column": "Amount", "agg": "mean"}, "Campus")
        self.assertIsNone(mean["segments"][0]["share_pct"])

    def test_ANA019_dashboard_tile_limits_and_kinds(self):
        with self.assertRaises(ValidationError):
            bi.dashboard(fee_frame(), [])
        with self.assertRaises(ValidationError):
            bi.dashboard(fee_frame(), [{"kind": "kpi", "kpi": {"name": "x", "column": "Amount"}}] * 25)
        with self.assertRaises(ValidationError):
            bi.dashboard(fee_frame(), [{"kind": "poem"}])
        out = bi.dashboard(fee_frame(), [{"kind": "kpi", "kpi": {"name": "Fees", "column": "Amount", "agg": "sum"}}, {"kind": "chart", "spec": {"type": "bar", "x": "Campus", "y": "Amount", "agg": "sum"}}, {"kind": "table", "kpi": {"name": "Fees", "column": "Amount", "agg": "sum"}, "by": "Campus"}])
        self.assertEqual([t["kind"] for t in out["tiles"]], ["kpi", "chart", "table"])


class Finance(unittest.TestCase):
    BASE = {"revenue": 10_000_000, "cogs": 3_000_000, "opex": 4_500_000, "salaries": 5_000_000, "cash": 900_000, "receivables": 2_000_000, "inventory": 100_000, "current_liabilities": 2_500_000, "total_assets": 20_000_000,
            "total_liabilities": 8_000_000, "equity": 12_000_000, "fee_billed": 10_000_000, "fee_collected": 8_200_000, "payables": 1_000_000}

    def test_ANA020_ratios_are_the_textbook_formulas(self):
        r = {x["ratio"]: x["value"] for x in finance.ratios(self.BASE)["ratios"]}
        self.assertAlmostEqual(r["Current ratio"], (900_000 + 2_000_000 + 100_000) / 2_500_000)
        self.assertAlmostEqual(r["Quick ratio"], (3_000_000 - 100_000) / 2_500_000)
        self.assertAlmostEqual(r["Gross margin %"], 70.0)
        self.assertAlmostEqual(r["Net margin %"], 25.0)
        self.assertAlmostEqual(r["Days fees outstanding (DSO)"], 2_000_000 / 10_000_000 * 365)
        self.assertAlmostEqual(r["Debt to equity"], 8 / 12)
        self.assertAlmostEqual(r["Fee collection rate %"], 82.0)

    def test_ANA020_missing_inputs_are_listed_not_invented(self):
        out = finance.ratios({"revenue": 100.0, "cogs": 40.0})
        names = {r["ratio"] for r in out["ratios"]}
        self.assertEqual(names, {"Gross margin %", "Net margin %"} - {"Net margin %"} | {"Net margin %"})
        self.assertTrue(any(m["ratio"] == "Current ratio" for m in out["missing"]))
        self.assertNotIn("Return on equity %", names)

    def test_ANA020_attention_list_flags_loss_and_weak_liquidity(self):
        out = finance.ratios({"revenue": 100.0, "cogs": 60.0, "opex": 70.0, "cash": 10.0, "current_liabilities": 100.0, "current_assets": 20.0})
        why = " ".join(a["why"] for a in out["attention"])
        self.assertIn("loss-making", why)
        self.assertIn("below 1", why)

    def test_ANA020_variance_direction_depends_on_income_or_expense(self):
        f = Frame.from_rows(["Line", "Budget", "Actual"], [["Tuition fees", 10e6, 9.2e6], ["Salaries", 5e6, 5.3e6], ["Utilities", 0.8e6, 0.7e6]])
        v = finance.variance(f, line="Line", budget="Budget", actual="Actual")
        by = {l["line"]: l for l in v["lines"]}
        self.assertEqual(by["Tuition fees"]["direction"], "adverse")        # income below budget
        self.assertEqual(by["Salaries"]["direction"], "adverse")            # spending above budget
        self.assertEqual(by["Utilities"]["direction"], "favourable")        # spending below budget
        self.assertAlmostEqual(v["summary"]["surplus"]["actual"], 9.2e6 - 6.0e6)
        self.assertIn("Tuition fees", v["headline"])
        with self.assertRaises(ValidationError):
            finance.variance(Frame.from_rows(["Line", "Budget", "Actual"], [["x", None, None]]), line="Line", budget="Budget", actual="Actual")

    def test_ANA020_fee_ledger_ageing_and_arrears_concentration(self):
        today = dt.date(2026, 3, 1)
        rows = [["S1", 50000, 10000, dt.date(2025, 10, 1)], ["S2", 50000, 50000, dt.date(2025, 10, 1)], ["S3", 50000, 20000, dt.date(2026, 2, 10)], ["S4", 50000, 0, dt.date(2026, 4, 1)], ["S5", 50000, 55000, dt.date(2025, 10, 1)]] + [["X%d" % i, 1000, 1000, dt.date(2025, 10, 1)] for i in range(10)]
        led = finance.fee_ledger(Frame.from_rows(["Stu", "Billed", "Paid", "Due"], rows), student="Stu", billed="Billed", paid="Paid", due_date="Due", as_at=today)
        ages = {a["bucket"]: a["amount"] for a in led["ageing"]}
        self.assertEqual(ages["over 90 days"], 40000)
        self.assertEqual(ages["1-30 days"], 30000)
        self.assertEqual(ages["current (not yet due)"], 50000)
        self.assertEqual(led["outstanding"], 120000)
        self.assertEqual(led["overpayments"], 5000)
        self.assertAlmostEqual(led["billed"], 5 * 50000 + 10 * 1000)
        self.assertEqual(led["students_in_arrears"], 3)

    def test_ANA020_npv_irr_payback_agree_with_closed_forms(self):
        c = finance.cash_projection([-1000, 400, 400, 400], 0.10)
        self.assertAlmostEqual(c["npv"], -1000 + 400 / 1.1 + 400 / 1.21 + 400 / 1.331, 8)
        self.assertAlmostEqual(c["irr"], 0.09700, delta=1e-4)
        self.assertAlmostEqual(c["payback_periods"], 2.5, 6)
        self.assertLess(c["npv"], 0)
        self.assertIn("does not earn", c["decision_note"])
        with self.assertRaises(ValidationError):
            finance.cash_projection([100, 200], 0.1)
        self.assertTrue(finance.cash_projection([-100, 300, -250, 200], 0.1)["multiple_irr_warning"])

    def test_ANA020_amortisation_balances_to_zero_and_matches_pmt(self):
        a = finance.amortisation(120000, 0.12, 12)
        self.assertAlmostEqual(a["payment"], 120000 * 0.01 / (1 - 1.01 ** -12), 8)
        self.assertAlmostEqual(a["schedule"][-1]["balance"], 0.0, 6)
        self.assertAlmostEqual(a["total_paid"], sum(r["payment"] for r in a["schedule"]), 6)
        self.assertAlmostEqual(sum(r["principal"] for r in a["schedule"]), 120000, 4)
        zero = finance.amortisation(1200, 0.0, 12)
        self.assertAlmostEqual(zero["payment"], 100.0)
        for bad in ((0, 0.1, 12), (100, -0.1, 12), (100, 0.1, 0), (100, 0.1, 9999)):
            with self.assertRaises(ValidationError):
                finance.amortisation(*bad)

    def test_ANA020_break_even(self):
        b = finance.break_even(200000, 500, 300, expected_units=1500)
        self.assertAlmostEqual(b["break_even_units"], 1000.0)
        self.assertAlmostEqual(b["margin_of_safety_pct"], 100 * 500 / 1500)
        self.assertAlmostEqual(b["expected_profit"], 1500 * 200 - 200000)
        with self.assertRaises(ValidationError):
            finance.break_even(1000, 100, 120)

    def test_ANA020_line_detection(self):
        got = {l["name"]: l["item"] for l in finance.detect_lines(["Tuition fees", "Staff salaries", "Cash at bank", "M-Pesa float", "Fees in advance", "Bank loan", "Mystery"])}
        self.assertEqual(got["Tuition fees"], "revenue")
        self.assertEqual(got["Staff salaries"], "salaries")
        self.assertEqual(got["Cash at bank"], "cash")
        self.assertEqual(got["Fees in advance"], "deferred_income")
        self.assertEqual(got["Bank loan"], "loans")
        self.assertIsNone(got["Mystery"])


def results_frame(seed=4, students=80):
    rnd = random.Random(seed)
    rows = []
    for s in range(students):
        ab = rnd.gauss(58, 12)
        for u in ["MATH", "ACC", "ICT", "MKT"]:
            for t in ["2025-T1", "2025-T2"]:
                sc = max(0, min(100, ab + rnd.gauss(-9 if u == "MATH" else 0, 7) + (-15 if (t == "2025-T2" and s % 10 == 0) else 0)))
                rows.append([f"B{s}", u, t, sc, ["Thika", "Nairobi"][s % 2], ["M", "F"][s % 4 // 2], min(100.0, max(20.0, 60 + 0.5 * (sc - 58) + rnd.gauss(0, 10)))])
    return Frame.from_rows(["stu", "unit", "term", "score", "campus", "gender", "att"], rows)


MAP = {"student": "stu", "score": "score", "unit": "unit", "term": "term", "campus": "campus", "gender": "gender", "attendance": "att"}


class Academic(unittest.TestCase):
    def test_ANA021_grade_boundaries_and_classification(self):
        sc = academic.scheme_from(None)
        self.assertEqual([academic.grade_of(x, sc)[0] for x in (100, 70, 69.9, 60, 50, 40, 39.9, 0)], ["A", "A", "B", "B", "C", "D", "E", "E"])
        self.assertEqual(academic.classify(70, sc), "First Class")
        self.assertEqual(academic.classify(44, sc), "Pass")
        self.assertEqual(academic.classify(39, sc), "Fail")
        custom = academic.scheme_from({"bands": [[80, "A", 4.0], [65, "B", 3.0]], "fail_grade": "F"})
        self.assertEqual(academic.grade_of(50, custom)[0], "F")

    def test_ANA021_overall_numbers_are_the_data_and_pass_rate_has_an_interval(self):
        f = results_frame()
        r = academic.analyse(f, MAP)
        scores = f.col("score")
        self.assertAlmostEqual(r["overall"]["mean"], sum(scores) / len(scores), 6)
        self.assertAlmostEqual(r["overall"]["pass_rate"], sum(1 for s in scores if s >= 40) / len(scores), 9)
        lo, hi = r["overall"]["pass_rate_ci95"]
        self.assertLess(lo, r["overall"]["pass_rate"])
        self.assertGreater(hi, r["overall"]["pass_rate"])
        self.assertEqual(sum(g["count"] for g in r["grade_distribution"]), len(scores))

    def test_ANA021_hardest_unit_is_found_and_unit_outliers_use_z(self):
        r = academic.analyse(results_frame(), MAP)
        self.assertEqual(r["units"][0]["unit"], "MATH")
        self.assertTrue(all(u["discrimination"] is None or -1 <= u["discrimination"] <= 1 for u in r["units"]))

    def test_ANA021_at_risk_reasons_are_stated_and_include_the_planted_decliners(self):
        r = academic.analyse(results_frame(), MAP, term_order=["2025-T1", "2025-T2"])
        flagged = {s["student"]: s for s in r["at_risk"]["students"]}
        planted = [f"B{s}" for s in range(0, 80, 10)]
        hit = [p for p in planted if p in flagged and any("fell" in x for x in flagged[p]["reasons"])]
        self.assertGreaterEqual(len(hit), 5)
        for s in flagged.values():
            self.assertTrue(s["reasons"])
        self.assertIn("conversation", r["at_risk"]["note"])
        self.assertGreater(r["progress"]["declined"], 3)

    def test_ANA021_attendance_relationship_and_group_comparison_cautions(self):
        r = academic.analyse(results_frame(), MAP)
        self.assertGreater(r["attendance"]["r"], 0.3)
        self.assertIn("association", r["attendance"]["reading"])
        self.assertIn("caution", r["group_comparisons"]["gender"])
        self.assertIn("campus", r["group_comparisons"])

    def test_ANA021_invalid_scores_are_counted_and_mapping_is_validated(self):
        f = Frame.from_rows(["stu", "score"], [[f"S{i}", 50.0 + i] for i in range(20)] + [["S99", 250.0], ["S98", -5.0]])
        r = academic.analyse(f, {"student": "stu", "score": "score"})
        self.assertEqual(r["rows_invalid_score"], 2)
        for bad in ({}, {"student": "stu"}, {"student": "stu", "score": "nope"}, {"student": "stu", "score": "stu"}):
            with self.assertRaises(ValidationError):
                academic.analyse(f, bad)

    def test_ANA021_credit_weighted_mean_and_gpa(self):
        rows = [["S1", "A", 80.0, 3.0], ["S1", "B", 40.0, 1.0]] + [[f"X{i}", "A", 60.0 + i, 3.0] for i in range(10)]
        r = academic.analyse(Frame.from_rows(["stu", "unit", "score", "credits"], rows), {"student": "stu", "score": "score", "unit": "unit", "credits": "credits"})
        s1 = next(s for s in r["students_summary"]["highest"] + r["students_summary"]["lowest"] if s["student"] == "S1")
        self.assertAlmostEqual(s1["weighted_mean"], (80 * 3 + 40 * 1) / 4)
        self.assertAlmostEqual(s1["gpa"], (4.0 * 3 + 1.0 * 1) / 4)


class Institution(unittest.TestCase):
    def roll(self):
        rows = []
        for s in range(60):
            first, last = (0, 5) if s % 3 else (0, 2)
            for t in range(first, last + 1):
                rows.append([f"S{s}", f"T{t + 1}", ["BBA", "BIT"][s % 2]])
        return Frame.from_rows(["stu", "term", "prog"], rows)

    def test_ANA022_retention_matrix_attrition_and_students_lost(self):
        r = institution.retention(self.roll(), student="stu", term="term", group="prog")
        c0 = r["matrix"][0]
        self.assertEqual(c0["size"], 60)
        self.assertEqual(c0["retained"][0], 100.0)
        self.assertAlmostEqual(c0["retained"][3], 100 * 40 / 60, 1)             # the 20 planted leavers are gone by T4
        self.assertEqual(r["students_lost"], 20)
        self.assertAlmostEqual(r["first_to_next_term_retention_pct"], 100.0)
        self.assertEqual(sum(g["lost"] for g in r["lost_by_group"]), 20)
        with self.assertRaises(ValidationError):
            institution.retention(Frame.from_rows(["stu", "term"], [["a", "T1"]] * 3), student="stu", term="term")

    def test_ANA022_enrolment_new_vs_returning_and_concentration(self):
        e = institution.enrolment(self.roll(), student="stu", term="term", group="prog")
        self.assertEqual(e["terms"][0]["new"], 60)
        self.assertEqual(e["terms"][1]["new"], 0)
        self.assertEqual(e["terms"][3]["headcount"], 40)
        self.assertEqual(e["concentration_reading"], "well spread across groups")

    def test_ANA022_scorecard_rag_and_composite(self):
        s = institution.scorecard([{"name": "Pass rate", "value": 0.85, "target": 0.8}, {"name": "Dropout", "value": 0.085, "target": 0.08, "direction": "lower"}, {"name": "Collection", "value": 0.6, "target": 0.9}, {"name": "NPS", "value": 40}])
        st = {k["name"]: k["status"] for k in s["kpis"]}
        self.assertEqual(st, {"Pass rate": "green", "Dropout": "amber", "Collection": "red", "NPS": "grey"})
        self.assertIn("Collection", s["headline"])
        self.assertLessEqual(s["composite_index"], 120)
        self.assertEqual(institution.rag(10, 10, "higher"), ("green", 1.0))
        with self.assertRaises(ValidationError):
            institution.rag(1, 1, "sideways")

    def test_ANA022_capacity_flags_over_and_under_use(self):
        c = institution.capacity(Frame.from_rows(["room", "n", "cap"], [["A", 50, 40], ["B", 10, 40], ["C", 30, 40]]), unit="room", enrolled="n", capacity_col="cap")
        self.assertEqual((c["over_capacity"], c["under_used"]), (["A"], ["B"]))
        self.assertEqual(c["shortfall_total"], 10)
        self.assertAlmostEqual(c["overall_utilisation_pct"], 75.0)

    def test_ANA022_portfolio_index_orders_programmes(self):
        rows = [["BBA", 80.0, 100], ["BBA", 70.0, 1], ["BIT", 50.0, 1], ["BIT", 55.0, 1], ["BAC", 65.0, 1], ["BAC", 66.0, 1], ["BMK", 60.0, 1], ["BMK", 61.0, 1]]
        p = institution.portfolio(Frame.from_rows(["prog", "score", "n"], rows), programme="prog", metrics=[{"column": "score", "agg": "mean", "name": "mean_score"}, {"column": "n", "agg": "sum", "name": "size"}], size_metric="size")
        self.assertEqual(p["programmes"][0]["programme"], "BBA")
        self.assertIn("pareto", p)
        with self.assertRaises(ValidationError):
            institution.portfolio(Frame.from_rows(["prog", "score"], [["a", 1.0], ["b", 2.0]]), programme="prog", metrics=[{"column": "score", "agg": "mean"}])


class DomainApi(AnaBase):
    def test_ANA019_kpi_registry_dashboard_and_sharing(self):
        did = self.upload_fees()
        k = self.c["student"].post("/ana/kpis", {"dataset_id": did, "spec": {"name": "Fees received", "column": "Amount", "agg": "sum", "date_column": "Date", "target": 50_000_000}})
        self.assertEqual(k["status"], 201, k["json"])
        kid = k["json"]["data"]["id"]
        ev = self.c["student"].post(f"/ana/kpis/{kid}/evaluate", {"start": "2025-01-01", "end": "2025-12-31", "previous": ["2024-01-01", "2024-12-31"]})
        self.assertEqual(ev["status"], 200, ev["json"])
        self.assertEqual(ev["json"]["data"]["result"]["movement"], "improving")
        bad = self.c["student"].post("/ana/kpis", {"dataset_id": did, "spec": {"name": "Broken", "column": "Nope", "agg": "sum"}})
        self.assertEqual(bad["status"], 422)
        d = self.c["student"].post("/ana/dashboards", {"dataset_id": did, "name": "Fees board", "tiles": [{"kind": "kpi", "kpi": {"name": "Fees", "column": "Amount", "agg": "sum"}}, {"kind": "chart", "spec": {"type": "bar", "x": "Campus", "y": "Amount", "agg": "sum"}}]})
        self.assertEqual(d["status"], 201, d["json"])
        rid = d["json"]["data"]["id"]
        r = self.c["student"].post(f"/ana/dashboards/{rid}/render", {})
        self.assertEqual([t["kind"] for t in r["json"]["data"]["tiles"]], ["kpi", "chart"])
        self.assertEqual(self.c["trainer"].get(f"/ana/dashboards/{rid}")["status"], 404)
        self.assertEqual(self.c["trainer"].get(f"/ana/kpis/{kid}")["status"], 404)

    def test_ANA019_explain_change_endpoint(self):
        did = self.upload_fees()
        r = self.res(did, "/explain-change", {"kpi": {"name": "Receipts", "column": "Amount", "agg": "sum"}, "date_col": "Date", "period_a": ["2023-01-01", "2023-12-31"], "period_b": ["2025-01-01", "2025-12-31"], "by": "Campus"})
        self.assertTrue(r["reconciles"])
        self.assertGreater(r["change"], 0)

    def test_ANA020_finance_endpoints_pure_and_dataset(self):
        c = self.c["student"]
        r = c.post("/ana/finance/ratios", {"values": Finance.BASE})
        self.assertEqual(r["status"], 200, r["json"])
        self.assertEqual(c.post("/ana/finance/cash-projection", {"flows": [-1000, 400, 400, 400], "rate": 0.1})["json"]["data"]["result"]["payback_periods"], 2.5)
        self.assertEqual(c.post("/ana/finance/amortisation", {"principal": 100000, "annual_rate": 0.12, "periods": 12})["status"], 200)
        self.assertEqual(c.post("/ana/finance/break-even", {"fixed": 1000, "price": 100, "variable": 120})["status"], 422)
        did = self.upload()
        led = self.res(did, "/finance/fee-ledger", {"student": "Reg No", "billed": "Fees Billed", "paid": "Fees Paid", "group": "Campus", "as_at": "2026-01-01"})
        self.assertGreater(led["collection_rate_pct"], 60)
        self.assertEqual(len(led["by_group"]), 3)

    def test_ANA021_academic_endpoint_on_the_fixture(self):
        did = self.upload(rows=student_rows(dirty=False))
        r = self.res(did, "/academic", {"mapping": {"student": "Reg No", "score": "Score", "unit": "Unit", "term": "Term", "campus": "Campus", "gender": "Gender", "attendance": "Attendance"}, "term_order": ["2025-T1", "2025-T2", "2025-T3"]})
        self.assertEqual(r["units"][0]["unit"], "MATH101")
        self.assertGreater(r["attendance"]["r"], 0.3)
        self.assertEqual(max(r["group_comparisons"]["campus"]["groups"], key=lambda g: g["mean"])["group"], "Nairobi")

    def test_ANA022_institution_endpoints(self):
        did = self.upload(rows=student_rows(dirty=False))
        s = self.res(did, "/institution/scorecard", {"kpis": [{"name": "Mean score", "column": "Score", "agg": "mean", "target": 60}, {"name": "Students", "column": "Reg No", "agg": "distinct", "target": 50}]})
        self.assertEqual(len(s["kpis"]), 2)
        e = self.res(did, "/institution/enrolment", {"student": "Reg No", "term": "Term", "group": "Campus", "term_order": ["2025-T1", "2025-T2", "2025-T3"]})
        self.assertEqual(e["terms"][0]["term"], "2025-T1")
        r = self.res(did, "/institution/retention", {"student": "Reg No", "term": "Term", "term_order": ["2025-T1", "2025-T2", "2025-T3"]})
        self.assertGreater(r["students_lost"], 0)


if __name__ == "__main__":
    unittest.main()
