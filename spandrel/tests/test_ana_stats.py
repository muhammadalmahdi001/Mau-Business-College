"""ANA006-ANA011: statistics integration, descriptive statistics, quality, missing data, outliers and pattern recognition.

Numerical routines are cross-checked against SciPy when it is installed (SciPy is a test-only dependency); the API tests assert that the analyses find what the fixture datasets plant."""
import math
import random
import unittest

from silas.ana import compare, describe, numeric as nm, patterns, quality, stat_tests
from silas.ana.frame import Frame
from silas.errors import ValidationError
from tests.ana_base import AnaBase, student_rows

try:
    import scipy.stats as st
except ImportError:                                    # pragma: no cover
    st = None
need_scipy = unittest.skipIf(st is None, "scipy only needed for cross-checks")

X = [2.1, 3.4, 5.6, 7.7, 9.9, 12.1, 15.0, 3.3, 8.8, 6.1, 4.4, 10.2]
Y = [1.2, 2.9, 6.0, 8.1, 9.5, 13.0, 14.2, 3.9, 9.0, 5.5, 4.0, 11.5]


class NumericAgainstScipy(unittest.TestCase):
    @need_scipy
    def test_ANA007_moments_match_scipy(self):
        self.assertAlmostEqual(nm.skewness(X), float(st.skew(X, bias=False)), 9)
        self.assertAlmostEqual(nm.excess_kurtosis(X), float(st.kurtosis(X, bias=False)), 9)
        self.assertAlmostEqual(nm.stdev(X), float(st.tstd(X)), 9)
        self.assertAlmostEqual(nm.quantile(sorted(X), 0.37), float(__import__("numpy").quantile(X, 0.37)), 9)

    @need_scipy
    def test_ANA006_correlation_and_regression_match_scipy(self):
        self.assertAlmostEqual(nm.pearson_r(X, Y), st.pearsonr(X, Y)[0], 10)
        self.assertAlmostEqual(nm.correlation_p(nm.pearson_r(X, Y), len(X)), st.pearsonr(X, Y)[1], 10)
        self.assertAlmostEqual(nm.spearman_r(X, Y), st.spearmanr(X, Y)[0], 10)
        o, r = nm.ols_simple(X, Y), st.linregress(X, Y)
        self.assertAlmostEqual(o["slope"], r.slope, 10)
        self.assertAlmostEqual(o["intercept"], r.intercept, 10)
        self.assertAlmostEqual(o["p_slope"], r.pvalue, 10)
        self.assertAlmostEqual(o["r2"], r.rvalue ** 2, 10)

    @need_scipy
    def test_ANA013_tests_match_scipy(self):
        rnd = random.Random(2)
        g = {k: [rnd.gauss(60 + 5 * i, 10) for _ in range(25 + 5 * i)] for i, k in enumerate("abc")}
        self.assertAlmostEqual(compare.anova(g)["p"], st.f_oneway(*g.values()).pvalue, 10)
        self.assertAlmostEqual(compare.kruskal_wallis(g)["p"], st.kruskal(*g.values()).pvalue, 8)
        a, b = g["a"], g["c"]
        self.assertAlmostEqual(compare.welch_t(a, b)["p"], st.ttest_ind(a, b, equal_var=False).pvalue, 10)
        self.assertAlmostEqual(compare.mann_whitney(a, b)["p"], st.mannwhitneyu(a, b, method="asymptotic").pvalue, 6)
        self.assertAlmostEqual(nm.jarque_bera(X * 3)["p"], st.jarque_bera(X * 3).pvalue, 10)

    def test_ANA007_ranks_handle_ties_and_empty_cases(self):
        self.assertEqual(nm.ranks([10, 20, 20, 30]), [1.0, 2.5, 2.5, 4.0])
        self.assertIsNone(nm.pearson_r([1, 2], [1, 2]))
        self.assertIsNone(nm.pearson_r([1, 1, 1, 1], [1, 2, 3, 4]))
        with self.assertRaises(ValidationError):
            nm.quantile([], 0.5)

    def test_ANA011_kmeans_is_deterministic_and_finds_separated_groups(self):
        rnd = random.Random(1)
        pts = [[rnd.gauss(0, 0.3), rnd.gauss(0, 0.3)] for _ in range(40)] + [[rnd.gauss(6, 0.3), rnd.gauss(6, 0.3)] for _ in range(40)]
        a, b = nm.kmeans(pts, 2), nm.kmeans(pts, 2)
        self.assertEqual(a["labels"], b["labels"])
        self.assertEqual(len(set(a["labels"][:40])), 1)
        self.assertNotEqual(a["labels"][0], a["labels"][-1])
        self.assertGreater(nm.silhouette(pts, a["labels"]), 0.8)


class DescriptiveUnits(unittest.TestCase):
    def frame(self):
        rnd = random.Random(3)
        return Frame.from_rows(["Campus", "Score", "Paid"], [[rnd.choice(["A", "B", "C"]), rnd.gauss(60, 10), rnd.choice(["yes", "no"])] for _ in range(120)])

    def test_ANA007_numeric_summary_fields_and_ci_contains_mean(self):
        f = self.frame()
        d = describe.describe_column(f, "Score")
        for k in ("mean", "median", "sd", "q1", "q3", "iqr", "skewness", "excess_kurtosis", "normality", "histogram", "shape", "ci_mean"):
            self.assertIn(k, d)
        self.assertLess(d["ci_mean"][0], d["mean"])
        self.assertGreater(d["ci_mean"][1], d["mean"])
        self.assertEqual(d["count"] + d["missing"], 120)

    def test_ANA007_categorical_boolean_and_label_variants(self):
        f = Frame.from_rows(["c"], [["Thika"], ["thika "], ["THIKA"], ["Nairobi"]] * 5)
        d = describe.describe_column(f, "c")
        self.assertTrue(d["label_variants"])
        b = describe.describe_column(self.frame(), "Paid")
        self.assertEqual(b["kind"], "boolean")
        self.assertAlmostEqual(b["true_rate"], 0.5, delta=0.2)

    def test_ANA007_group_describe_and_overall_agree(self):
        f = self.frame()
        g = describe.group_describe(f, "Score", ["Campus"])
        self.assertEqual(sum(r["count"] for r in g["groups"]), 120)
        tot = sum(r["sum"] for r in g["groups"])
        self.assertAlmostEqual(tot, g["overall"]["sum"], 6)
        with self.assertRaises(ValidationError):
            describe.group_describe(f, "Campus", ["Paid"])

    def test_ANA007_crosstab_chi_square_and_warning_for_sparse_cells(self):
        f = Frame.from_rows(["a", "b"], [["x", "p"]] * 30 + [["y", "q"]] * 30 + [["x", "q"]] * 2 + [["y", "p"]] * 1)
        c = describe.crosstab(f, "a", "b")
        self.assertGreater(c["association"]["cramers_v"], 0.8)
        self.assertLess(c["association"]["p"], 0.001)
        sparse = Frame.from_rows(["a", "b"], [["x", "p"], ["y", "q"], ["z", "r"], ["x", "q"], ["y", "r"], ["z", "p"]] * 2)
        self.assertIn("warning", describe.crosstab(sparse, "a", "b"))

    def test_ANA007_correlation_matrix_symmetry_and_bonferroni(self):
        rnd = random.Random(1)
        rows = [[v, 2 * v + rnd.gauss(0, 1), rnd.gauss(0, 1)] for v in [rnd.gauss(0, 1) for _ in range(60)]]
        m = describe.correlation_matrix(Frame.from_rows(["a", "b", "c"], rows))
        self.assertEqual(m["matrix"][0][1], m["matrix"][1][0])
        self.assertEqual(m["pairs"][0]["a"] + m["pairs"][0]["b"], "ab")
        self.assertGreaterEqual(m["pairs"][0]["p_bonferroni"], m["pairs"][0]["p"])
        with self.assertRaises(ValidationError):
            describe.correlation_matrix(Frame.from_rows(["a"], [[1], [2]]))

    def test_ANA007_frequency_table_cumulative_percent_reaches_100(self):
        t = describe.frequency_table(self.frame(), "Campus")
        self.assertAlmostEqual(t["rows"][-1]["cum_pct"], 100.0, 1)
        b = describe.frequency_table(self.frame(), "Score", bins=5)
        self.assertEqual(sum(r["count"] for r in b["rows"]), 120)


class QualityUnits(unittest.TestCase):
    def dirty(self):
        rows = [[f"S{i}", 50 + i % 20, "Thika", f"u{i}@mau.ac.ke", "0712345678"] for i in range(50)]
        rows += [["S1", 50, "Thika", "u1@mau.ac.ke", "0712345678"]]                        # exact duplicate
        rows += [["S60", -999, "thika", "not-an-email", "12"]] * 6                         # sentinel, label variant, bad e-mail, bad phone
        rows += [["S70", 400, "Nairobi", None, None]]
        return Frame.from_rows(["Reg No", "Age Score", "Campus", "Email", "Phone"], rows)

    def test_ANA008_finds_planted_problems(self):
        q = quality.assess_quality(self.dirty(), expected_ranges={"Age Score": (0, 100)})
        rules = {f["rule"] for f in q["findings"]}
        for r in ("duplicate rows", "invalid e-mail", "out of expected range", "possible missing-value code", "unusual phone number"):
            self.assertIn(r, rules)
        self.assertLess(q["overall_score"], 95)
        self.assertEqual(set(q["dimensions"]), {"completeness", "uniqueness", "validity", "consistency", "timeliness", "plausibility"})

    def test_ANA008_clean_data_scores_high_and_has_no_high_findings(self):
        rows = [[f"S{i}", 40 + (i * 7) % 50, "Thika" if i % 2 else "Nairobi"] for i in range(80)]
        q = quality.assess_quality(Frame.from_rows(["Reg No", "Score", "Campus"], rows))
        self.assertGreaterEqual(q["overall_score"], 95)
        self.assertEqual([f for f in q["findings"] if f["severity"] == "high"], [])

    def test_ANA008_duplicate_key_and_future_birth_date(self):
        import datetime as dt
        rows = [[f"S{i % 40}", dt.date(2005, 1, 1)] for i in range(45)] + [["S99", dt.date(2090, 1, 1)]]
        q = quality.assess_quality(Frame.from_rows(["Reg No", "DOB"], rows), key=["Reg No"], today=dt.date(2026, 1, 1))
        rules = {f["rule"] for f in q["findings"]}
        self.assertIn("duplicate key", rules)
        self.assertIn("birth date in the future", rules)

    def test_ANA008_quality_score_is_reproducible_for_a_fixed_today(self):
        import datetime as dt
        a = quality.assess_quality(self.dirty(), today=dt.date(2026, 1, 1))
        b = quality.assess_quality(self.dirty(), today=dt.date(2030, 1, 1))
        self.assertEqual(a["overall_score"], quality.assess_quality(self.dirty(), today=dt.date(2026, 1, 1))["overall_score"])
        self.assertTrue(b["dimensions"]["timeliness"] <= a["dimensions"]["timeliness"])

    def test_ANA009_missing_patterns_dependence_and_hidden_codes(self):
        rnd = random.Random(4)
        rows = []
        for i in range(300):
            campus = "Thika" if i % 3 == 0 else "Nairobi"
            att = None if (campus == "Thika" and rnd.random() < 0.6) else rnd.gauss(70, 10)
            rows.append([campus, att, rnd.gauss(55, 8), "unknown" if i % 25 == 0 else "ok"])
        f = Frame.from_rows(["Campus", "Attendance", "Score", "Status"], rows)
        m = quality.missing_analysis(f)
        self.assertTrue(any(d["column"] == "Attendance" and d["depends_on"] == "Campus" for d in m["dependence"]))
        self.assertIn("related to other recorded variables", m["mechanism_assessment"])
        self.assertTrue(any(h["column"] == "Status" for h in m["hidden_missing_codes"]))
        self.assertAlmostEqual(m["complete_rows_pct"], 100 * m["complete_rows"] / 300, 1)

    def test_ANA009_random_missingness_is_not_called_dependent(self):
        rnd = random.Random(8)
        rows = [[rnd.choice("AB"), None if rnd.random() < 0.15 else rnd.gauss(0, 1), rnd.gauss(0, 1)] for _ in range(400)]
        m = quality.missing_analysis(Frame.from_rows(["g", "x", "y"], rows))
        self.assertEqual(m["dependence"], [])
        self.assertIn("compatible with MCAR", m["mechanism_assessment"])

    def test_ANA009_imputation_flags_every_filled_cell_and_validates_strategy(self):
        f = Frame.from_rows(["g", "x"], [["a", 1.0], ["a", None], ["b", 5.0], ["b", None], ["b", 7.0]])
        out, info = quality.impute(f, "x", "median")
        self.assertEqual(out.col("x_imputed"), [False, True, False, True, False])
        self.assertEqual(out.col("x")[1], 5.0)
        g, _ = quality.impute(f, "x", "group_median", group_by="g")
        self.assertEqual(g.col("x")[1], 1.0)
        self.assertEqual(g.col("x")[3], 6.0)
        ff, i2 = quality.impute(f, "x", "forward_fill")
        self.assertEqual(ff.col("x"), [1.0, 1.0, 5.0, 5.0, 7.0])
        with self.assertRaises(ValidationError):
            quality.impute(f, "g", "mean")
        with self.assertRaises(ValidationError):
            quality.impute(f, "x", "magic")

    def test_ANA010_outlier_methods_find_planted_values_and_agree(self):
        rnd = random.Random(2)
        x = [rnd.gauss(50, 5) for _ in range(120)] + [150.0, -40.0]
        f = Frame.from_rows(["v"], [[v] for v in x])
        o = quality.detect_outliers(f, ["v"], methods=["iqr", "mad", "zscore", "grubbs", "percentile"])
        m = o["columns"][0]["methods"]
        for name in ("iqr", "mad", "grubbs"):
            self.assertIn(122, m[name]["rows"], name)               # row numbers are 1-based plus header
            self.assertIn(123, m[name]["rows"], name)
        self.assertGreaterEqual(len(o["consensus_rows"]), 2)
        self.assertIn("never removed", o["policy"])

    def test_ANA010_multivariate_outlier_that_is_ordinary_in_each_column(self):
        rnd = random.Random(6)
        rows = []
        for _ in range(150):
            a = rnd.gauss(0, 1)
            rows.append([a, a + rnd.gauss(0, 0.2)])
        rows.append([1.5, -1.5])                              # unremarkable on each axis, impossible jointly
        f = Frame.from_rows(["a", "b"], rows)
        uni = quality.detect_outliers(f, ["a", "b"], methods=["mad"])
        self.assertEqual(sum(c["methods"]["mad"]["count"] for c in uni["columns"]), 0)
        multi = quality.detect_outliers(f, ["a", "b"], methods=["mad"], multivariate=True)["multivariate"]
        self.assertTrue(any(r["row"] == 152 for r in multi["rows"]))

    def test_ANA010_unknown_method_and_non_numeric_column_are_rejected(self):
        f = Frame.from_rows(["a", "b"], [[1, "x"]] * 10)
        with self.assertRaises(ValidationError):
            quality.detect_outliers(f, ["a"], methods=["magic"])
        with self.assertRaises(ValidationError):
            quality.detect_outliers(f, ["b"])

    def test_ANA010_grubbs_needs_enough_data_and_respects_alpha(self):
        self.assertEqual(quality.grubbs_outliers([1, 2, 3, 100]), [])
        x = [10 + 0.1 * i for i in range(30)] + [60]
        self.assertEqual(quality.grubbs_outliers(x), [30])


class PatternUnits(unittest.TestCase):
    def test_ANA011_finds_planted_relationships(self):
        rnd = random.Random(5)
        rows = []
        for i in range(240):
            a = rnd.gauss(50, 10)
            b = rnd.gauss(20, 4)
            dept = ["Bus", "ICT", "Acc"][i % 3]
            rows.append([i, dept, a, b, a + b, 2 * a + 3, rnd.gauss(70, 8) + (9 if dept == "ICT" else 0)])
        f = Frame.from_rows(["idx", "dept", "a", "b", "c", "d", "score"], rows)
        res = patterns.recognise_patterns(f)
        kinds = {p["type"] for p in res["patterns"]}
        self.assertIn("derived", kinds)
        self.assertIn("category_effect", kinds)
        self.assertIn("sequence", kinds)
        derived = [p["description"] for p in res["patterns"] if p["type"] == "derived"]
        self.assertTrue(any("c = a + b" in d or "c = b + a" in d for d in derived))
        eff = next(p for p in res["patterns"] if p["type"] == "category_effect" and p["columns"] == ["dept", "score"])
        self.assertEqual(list(eff["evidence"]["group_means"])[0], "ICT")

    def test_ANA011_no_patterns_in_noise_and_ranked_by_strength(self):
        rnd = random.Random(12)
        f = Frame.from_rows(["a", "b", "c"], [[rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1)] for _ in range(150)])
        res = patterns.recognise_patterns(f)
        self.assertEqual([p for p in res["patterns"] if p["type"] in ("correlation", "derived", "category_effect")], [])
        strengths = [p["strength"] for p in res["patterns"]]
        self.assertEqual(strengths, sorted(strengths, reverse=True))

    def test_ANA011_functional_dependency_programme_determines_department(self):
        rows = [[p, {"BBA": "Business", "BIT": "ICT", "BAC": "Business"}[p], i] for i, p in enumerate(["BBA", "BIT", "BAC"] * 30)]
        deps = patterns.functional_dependencies(Frame.from_rows(["programme", "dept", "n"], rows))
        self.assertTrue(any(d["columns"] == ["programme", "dept"] and d["evidence"]["exact"] for d in deps))

    def test_ANA011_clusters_report_weak_structure_honestly(self):
        rnd = random.Random(3)
        f = Frame.from_rows(["x", "y"], [[rnd.gauss(0, 1), rnd.gauss(0, 1)] for _ in range(100)])
        c = patterns.find_clusters(f)
        self.assertIn(c["structure"], ("weak", "no real cluster structure", "reasonable"))
        self.assertIn("overlap" if c["silhouette"] < 0.35 else "descriptive", c["note"])
        with self.assertRaises(ValidationError):
            patterns.find_clusters(Frame.from_rows(["x"], [[1.0]] * 30))

    def test_ANA011_clustering_large_data_fits_a_sample_and_extends_to_every_row(self):
        import time
        rnd = random.Random(3)
        rows = [[rnd.gauss(0, 0.5), rnd.gauss(0, 0.5)] for _ in range(6000)] + [[rnd.gauss(8, 0.5), rnd.gauss(8, 0.5)] for _ in range(6000)]
        t0 = time.time()
        c = patterns.find_clusters(Frame.from_rows(["x", "y"], rows))
        self.assertLess(time.time() - t0, 25.0)
        self.assertEqual(c["k"], 2)
        self.assertEqual(sum(cl["size"] for cl in c["clusters"]), 12000)
        self.assertEqual(sorted(cl["size"] for cl in c["clusters"]), [6000, 6000])

    def test_ANA011_concentration_and_zero_inflation(self):
        rows = [[1_000_000.0 + i if i < 5 else 1000.0 + i, 0.0 if i % 3 else 5.0 + i] for i in range(60)]
        res = patterns.distribution_patterns(Frame.from_rows(["arrears", "late"], rows))
        self.assertTrue(any(p["type"] == "concentration" for p in res))
        self.assertTrue(any(p["type"] == "zero_inflated" for p in res))


class StatTestIntegration(unittest.TestCase):
    def frame(self):
        rnd = random.Random(7)
        return Frame.from_rows(["Campus", "Programme", "Score", "Att", "Study"], [[["Thika", "Nairobi"][i % 2], ["A", "B", "C"][i % 3], rnd.gauss(60 + (6 if i % 2 else 0), 9), rnd.gauss(70, 10), rnd.gauss(5, 1)] for i in range(150)])

    def test_ANA006_auto_selects_test_from_column_types(self):
        f = self.frame()
        a = stat_tests.run_test(f, "auto", {"outcome": "Score", "predictor": "Campus"})
        self.assertIn(a["selected"], ("t_test", "mann_whitney"))
        b = stat_tests.run_test(f, "auto", {"outcome": "Score", "predictor": "Programme"})
        self.assertEqual(b["selected"], "anova")
        c = stat_tests.run_test(f, "auto", {"outcome": "Score", "predictor": "Att"})
        self.assertIn(c["selected"], ("pearson", "spearman"))
        d = stat_tests.run_test(f, "auto", {"outcome": "Programme", "predictor": "Campus"})
        self.assertEqual(d["selected"], "chi_square")

    def test_ANA006_t_test_result_comes_from_the_res_engine_and_matches_welch(self):
        f = self.frame()
        r = stat_tests.run_test(f, "t_test", {"value": "Score", "by": "Campus"})
        a = [v for c, v in zip(f.col("Campus"), f.col("Score")) if c == "Nairobi"]
        b = [v for c, v in zip(f.col("Campus"), f.col("Score")) if c == "Thika"]
        self.assertAlmostEqual(r["result"]["p"], compare.welch_t(a, b)["p"], delta=1e-4)          # the RES engine rounds p to 4 decimals
        self.assertEqual(r["groups"], {"Nairobi": len(a), "Thika": len(b)})

    def test_ANA006_misuse_is_explained(self):
        f = self.frame()
        with self.assertRaises(ValidationError) as cm:
            stat_tests.run_test(f, "t_test", {"value": "Score", "by": "Programme"})
        self.assertIn("exactly two groups", str(cm.exception))
        with self.assertRaises(ValidationError):
            stat_tests.run_test(f, "t_test", {"value": "Campus", "by": "Programme"})
        with self.assertRaises(ValidationError):
            stat_tests.run_test(f, "magic", {})
        with self.assertRaises(ValidationError):
            stat_tests.run_test(f, "regression", {"y": "Score", "predictors": []})
        with self.assertRaises(ValidationError):
            stat_tests.run_test(f, "pearson", {"x": "Score", "y": "Campus"})

    def test_ANA006_regression_reports_rows_dropped_and_needs_enough_rows(self):
        rows = [[float(i), 2.0 * i + 1, 3.0] if i % 5 else [float(i), None, 3.0] for i in range(40)]
        f = Frame.from_rows(["x", "y", "z"], rows)
        r = stat_tests.run_test(f, "regression", {"y": "y", "predictors": ["x"]})
        self.assertEqual(r["rows_dropped"], 8)
        self.assertAlmostEqual(r["result"]["r_squared"], 1.0, 6)
        with self.assertRaises(ValidationError):
            stat_tests.run_test(Frame.from_rows(["x", "y"], [[1.0, 2.0], [2.0, 3.0]]), "regression", {"y": "y", "predictors": ["x"]})


class AnalysisApi(AnaBase):
    def test_ANA007_describe_endpoint_covers_every_column_and_stores_a_run(self):
        did = self.upload()
        out = self.go(did, "/describe")
        names = [v["column"] for v in out["result"]["variables"]]
        self.assertEqual(names, ["Reg No", "Student Name", "Campus", "Programme", "Gender", "Term", "Unit", "Score", "Attendance", "Fees Billed", "Fees Paid", "Joined"])
        self.assertTrue(out["run_id"].startswith("ar_"))
        self.assertEqual(len(out["result_hash"]), 64)
        runs = self.c["student"].get("/ana/runs", query=f"dataset_id={did}")["json"]["data"]
        self.assertEqual(runs[0]["run_id"], out["run_id"])

    def test_ANA008_quality_finds_the_planted_impossible_scores_and_missing_attendance(self):
        did = self.upload()
        q = self.res(did, "/quality", {"expected_ranges": {"Score": [0, 100]}})
        rules = {(f["column"], f["rule"]) for f in q["findings"]}
        self.assertIn(("Score", "out of expected range"), rules)
        bad = next(f for f in q["findings"] if f["column"] == "Score" and f["rule"] == "out of expected range")
        self.assertEqual(bad["count"], 3)
        self.assertLess(q["column_completeness"]["Attendance"], 100)

    def test_ANA009_missing_endpoint_reports_attendance_gaps(self):
        did = self.upload()
        m = self.res(did, "/missing")
        att = next(c for c in m["columns"] if c["column"] == "Attendance")
        self.assertEqual(att["missing"], 15)

    def test_ANA010_outliers_endpoint_flags_the_450_marks(self):
        did = self.upload()
        o = self.res(did, "/outliers", {"columns": ["Score"], "methods": ["iqr", "mad"]})
        col = o["columns"][0]["methods"]["mad"]
        self.assertGreaterEqual(col["count"], 3)
        self.assertIn(450.0, col["values"])

    def test_ANA011_patterns_endpoint_finds_attendance_marks_relation_and_campus_effect(self):
        did = self.upload(rows=student_rows(dirty=False))
        p = self.res(did, "/patterns")
        found = {(tuple(x["columns"]), x["type"]) for x in p["patterns"]}
        self.assertTrue((("Score", "Attendance"), "correlation") in found or (("Attendance", "Score"), "correlation") in found, sorted(found))
        cg = self.res(did, "/compare/groups", {"value": "Score", "by": "Campus"})            # a 7-mark campus effect is real but below the 'pattern' effect-size bar
        self.assertTrue(cg["significant"])
        self.assertEqual(max(cg["groups"], key=lambda g: g["mean"])["group"], "Nairobi")

    def test_ANA006_stat_test_endpoint_runs_and_explains_bad_requests(self):
        did = self.upload(rows=student_rows(dirty=False))
        r = self.res(did, "/stats/test", {"test": "anova", "params": {"value": "Score", "by": "Campus"}})
        self.assertLess(r["result"]["p"], 0.001)
        bad = self.go(did, "/stats/test", {"test": "t_test", "params": {"value": "Score", "by": "Programme"}}, expect=422)
        self.assertIn("exactly two groups", bad["error"]["message"])
        self.assertEqual(self.c["student"].get("/ana/stats/sample-size", query="method=cochran&population=1000")["status"], 200)

    def test_ANA007_correlation_and_crosstab_endpoints(self):
        did = self.upload()
        c = self.res(did, "/describe/correlation", {"columns": ["Score", "Attendance"]})
        self.assertEqual({c["pairs"][0]["a"], c["pairs"][0]["b"]}, {"Score", "Attendance"})
        self.assertGreater(c["pairs"][0]["r"], 0.15)
        x = self.res(did, "/describe/crosstab", {"a": "Campus", "b": "Programme"})
        self.assertEqual(x["n"], sum(x["row_totals"]))
        f = self.res(did, "/describe/frequency", {"column": "Campus"})
        self.assertEqual(f["distinct"], 3)


if __name__ == "__main__":
    unittest.main()
