"""ANA012-ANA014: trends, comparative analysis and forecasting - including that the planted structure (trend, December peak, level shift) is recovered."""
import datetime as dt
import math
import random
import unittest

from silas.ana import compare, forecast, timeseries as ts, trends
from silas.ana.frame import Frame
from silas.errors import DependencyMissing, ValidationError
from tests.ana_base import AnaBase, student_rows

try:
    import scipy.stats as st
except ImportError:                                    # pragma: no cover
    st = None


def monthly_frame(months=36, slope=20.0, seed=1, peak=True, noise=15.0):
    rnd = random.Random(seed)
    rows = []
    for k in range(months):
        for _ in range(4):
            rows.append([dt.date(2023 + k // 12, k % 12 + 1, 5), 1000 + slope * k + (150 if (peak and k % 12 == 11) else 0) + rnd.gauss(0, noise)])
    return Frame.from_rows(["Date", "Fees"], rows)


class TimeSeriesHelpers(unittest.TestCase):
    def test_ANA012_period_keys_labels_and_gap_filling(self):
        f = Frame.from_rows(["d", "v"], [[dt.date(2025, 1, 5), 1.0], [dt.date(2025, 4, 9), 3.0]])
        s = ts.series_from_frame(f, "d", "v", period="month", how="sum")
        self.assertEqual(s["labels"], ["2025-01", "2025-02", "2025-03", "2025-04"])
        self.assertEqual(s["gaps_filled"], 2)
        self.assertEqual(s["values"], [1.0, 0.0, 0.0, 3.0])
        q = ts.series_from_frame(f, "d", "v", period="quarter", how="sum")
        self.assertEqual(q["labels"], ["2025-Q1", "2025-Q2"])
        w = ts.series_from_frame(Frame.from_rows(["d", "v"], [[dt.date(2025, 1, 6), 1.0], [dt.date(2025, 1, 13), 2.0]]), "d", "v", period="week")
        self.assertEqual(w["labels"], ["2025-W02", "2025-W03"])

    def test_ANA012_rows_without_dates_are_counted_not_silently_dropped(self):
        f = Frame.from_rows(["d", "v"], [[dt.date(2025, 1, 5), 1.0], [None, 5.0], [dt.date(2025, 2, 5), 2.0]])
        s = ts.series_from_frame(f, "d", "v", period="month", how="sum")
        self.assertEqual(s["rows_without_date"], 1)

    def test_ANA012_interpolation_edges_and_errors(self):
        v, n = ts.interpolate([None, 1.0, None, 3.0, None])
        self.assertEqual((v, n), ([1.0, 1.0, 2.0, 3.0, 3.0], 3))
        with self.assertRaises(ValidationError):
            ts.interpolate([None, None])
        with self.assertRaises(ValidationError):
            ts.series_from_frame(Frame.from_rows(["d", "v"], [["x", 1.0]] * 3), "d", "v")

    def test_ANA012_decomposition_recovers_seasonal_indices(self):
        x = [100 + 2 * i + [10, 0, -10, 0][i % 4] for i in range(24)]
        d = ts.decompose(x, 4)
        self.assertAlmostEqual(d["seasonal_indices"][0], 10, delta=0.5)
        self.assertAlmostEqual(d["seasonal_indices"][2], -10, delta=0.5)
        self.assertGreater(d["seasonal_strength"], 0.95)
        with self.assertRaises(ValidationError):
            ts.decompose(x[:5], 4)

    def test_ANA012_next_key_rolls_over_year_and_quarter(self):
        self.assertEqual(ts.next_key((2025, 12), "month"), (2026, 1))
        self.assertEqual(ts.next_key((2025, 4), "quarter"), (2026, 1))
        self.assertEqual(ts.next_key((2025, 12, 31), "day"), (2026, 1, 1))


class TrendAnalysis(unittest.TestCase):
    def test_ANA012_rising_series_is_significant_with_correct_slope_and_seasonality(self):
        r = trends.analyse_trend(monthly_frame(), date_col="Date", value_col="Fees", period="month", how="mean")
        self.assertLess(r["mann_kendall"]["p"], 1e-6)
        self.assertAlmostEqual(r["linear"]["slope_per_period"], 20.0, delta=2.0)
        self.assertIn("rose significantly", r["conclusion"])
        self.assertEqual(r["seasonality"]["season_length"], 12)
        self.assertEqual(r["seasonality"]["peak_position"], 12)

    def test_ANA012_flat_noise_is_not_called_a_trend(self):
        r = trends.analyse_trend(monthly_frame(slope=0.0, peak=False, noise=30), date_col="Date", value_col="Fees", period="month", how="mean")
        self.assertGreater(r["mann_kendall"]["p"], 0.01)
        self.assertIn("no statistically significant", r["conclusion"])

    @unittest.skipIf(st is None, "scipy cross-check")
    def test_ANA012_mann_kendall_tau_matches_scipy(self):
        x = [3, 5, 4, 8, 9, 7, 12, 11, 15, 14]
        mk = trends.mann_kendall(x)
        self.assertAlmostEqual(mk["tau"], st.kendalltau(range(len(x)), x)[0], 9)

    def test_ANA012_change_point_found_and_reported_relative_to_trend_when_trending(self):
        x = [10 + (0.0 if i < 15 else 6.0) + (i % 3) * 0.2 for i in range(30)]
        cps = trends.change_points(x)
        self.assertEqual(cps[0]["index"], 15)
        self.assertAlmostEqual(cps[0]["shift"], 6.0, delta=0.5)
        self.assertEqual(trends.change_points([1.0] * 20), [])

    def test_ANA012_growth_table_and_compound_growth(self):
        f = monthly_frame(slope=30, peak=False, noise=1)
        r = trends.analyse_trend(f, date_col="Date", value_col="Fees", period="month", how="mean")
        self.assertIsNone(r["growth"][0]["pct_change"])
        self.assertIsNotNone(r["growth"][13]["yoy_pct"])
        self.assertGreater(r["compound_growth"]["annualised_pct"], 0)

    def test_ANA012_too_short_series_is_refused(self):
        f = Frame.from_rows(["d", "v"], [[dt.date(2025, m, 1), float(m)] for m in range(1, 5)])
        with self.assertRaises(ValidationError) as cm:
            trends.analyse_trend(f, date_col="d", value_col="v")
        self.assertIn("at least", str(cm.exception))

    def test_ANA012_group_filter_isolates_one_campus(self):
        rows = [[dt.date(2024, m, 5), c, 100.0 + (m * 10 if c == "A" else 0)] for m in range(1, 13) for c in "AB"]
        f = Frame.from_rows(["d", "c", "v"], rows)
        a = trends.analyse_trend(f, date_col="d", value_col="v", how="sum", group=("c", "A"))
        b = trends.analyse_trend(f, date_col="d", value_col="v", how="sum", group=("c", "B"))
        self.assertLess(a["mann_kendall"]["p"], 0.001)
        self.assertGreater(b["mann_kendall"]["p"], 0.5)


class ComparativeAnalysis(unittest.TestCase):
    def frame(self):
        rnd = random.Random(9)
        return Frame.from_rows(["Campus", "Score", "Paid"], [[c, rnd.gauss({"Thika": 55, "Nairobi": 65, "Nakuru": 55}[c], 10), "yes" if rnd.random() < {"Thika": 0.5, "Nairobi": 0.8, "Nakuru": 0.5}[c] else "no"] for c in ["Thika", "Nairobi", "Nakuru"] * 60])

    def test_ANA013_three_groups_use_anova_and_holm_pairwise_find_nairobi(self):
        r = compare.compare_groups(self.frame(), "Score", "Campus")
        self.assertIn(r["test"]["name"], ("One-way ANOVA", "Welch ANOVA"))
        self.assertTrue(r["significant"])
        sig = {(p["a"], p["b"]) for p in r["pairwise"] if p["significant"]}
        self.assertIn(("Nairobi", "Thika"), sig)
        self.assertNotIn(("Nakuru", "Thika"), sig)
        for p in r["pairwise"]:
            self.assertGreaterEqual(p["p_holm"], p["p"])

    def test_ANA013_two_groups_report_effect_size_and_ci(self):
        f = self.frame().filter(lambda r: r["Campus"] != "Nakuru")
        r = compare.compare_groups(f, "Score", "Campus")
        self.assertEqual(r["test"]["name"], "Welch t-test")
        self.assertGreater(abs(r["effect_size"]["d"]), 0.7)
        lo, hi = r["test"]["ci95"]
        self.assertLess(lo, r["test"]["diff"])
        self.assertGreater(hi, r["test"]["diff"])

    def test_ANA013_skewed_small_groups_get_rank_tests(self):
        heavy_a = [1, 1, 2, 2, 3, 3, 4, 5, 60, 200]
        heavy_b = [4, 5, 6, 8, 9, 12, 15, 20, 90, 400]
        rows = [["a", float(v)] for v in heavy_a] + [["b", float(v)] for v in heavy_b]
        r = compare.compare_groups(Frame.from_rows(["g", "v"], rows), "v", "g")
        self.assertEqual(r["test"]["name"], "Mann-Whitney U")

    def test_ANA013_proportions_with_wilson_interval_odds_ratio(self):
        rnd = random.Random(4)
        f = Frame.from_rows(["Campus", "Paid"], [["Nairobi", "yes" if rnd.random() < 0.8 else "no"] for _ in range(200)] + [["Thika", "yes" if rnd.random() < 0.5 else "no"] for _ in range(200)])
        r = compare.compare_proportions(f, "Paid", "Campus", success="yes")
        self.assertTrue(r["significant"])
        nairobi, thika = r["groups"]
        self.assertGreater(nairobi["rate"], thika["rate"])
        self.assertGreater(r["odds_ratio"]["value"], 1.0)            # groups are sorted by name: Nairobi first
        self.assertGreater(r["odds_ratio"]["ci95"][0], 1.0)
        for g in r["groups"]:
            self.assertLessEqual(g["ci95_wilson"][0], g["rate"])
            self.assertGreaterEqual(g["ci95_wilson"][1], g["rate"])

    def test_ANA013_period_comparison_with_unequal_lengths_warns(self):
        rows = [[dt.date(2025, 1, 1) + dt.timedelta(days=i), 100.0 + i] for i in range(120)]
        f = Frame.from_rows(["d", "v"], rows)
        r = compare.compare_periods(f, "v", "d", ("2025-01-01", "2025-01-31"), ("2025-02-01", "2025-03-31"), how="sum")
        self.assertIn("warning", r)
        self.assertIn("per_day", r)
        with self.assertRaises(ValidationError):
            compare.compare_periods(f, "v", "d", ("2025-03-01", "2025-01-01"), ("2025-02-01", "2025-03-31"))
        with self.assertRaises(ValidationError):
            compare.compare_periods(f, "v", "d", ("2030-01-01", "2030-01-31"), ("2025-02-01", "2025-03-31"))

    def test_ANA013_benchmark_rank_percentile_and_unknown_entity(self):
        b = compare.benchmark(self.frame(), "Score", "Campus", "nairobi")
        self.assertEqual(b["rank"], 1)
        self.assertGreater(b["percentile"], 99)
        with self.assertRaises(ValidationError) as cm:
            compare.benchmark(self.frame(), "Score", "Campus", "Mombasa")
        self.assertIn("Nairobi", str(cm.exception.detail))

    def test_ANA013_group_comparison_scales_to_tens_of_thousands_of_rows(self):
        import time
        rnd = random.Random(2)
        f = Frame.from_rows(["Campus", "Score"], [[["T", "N", "K"][i % 3], round(rnd.gauss(60, 10), 1)] for i in range(30000)])
        t0 = time.time()
        r = compare.compare_groups(f, "Score", "Campus")
        self.assertLess(time.time() - t0, 5.0)                     # was ~25 s when a mean was recomputed per value
        self.assertEqual(sum(g["n"] for g in r["groups"]), 30000)

    def test_ANA013_group_validation(self):
        f = Frame.from_rows(["g", "v"], [["a", 1.0], ["b", 2.0]])
        with self.assertRaises(ValidationError):
            compare.compare_groups(f, "v", "g")
        with self.assertRaises(ValidationError):
            compare.compare_groups(self.frame(), "Campus", "Campus")


class Forecasting(unittest.TestCase):
    def test_ANA014_recommendation_beats_naive_on_trending_seasonal_data_and_is_backtested(self):
        r = forecast.forecast_frame(monthly_frame(48), date_col="Date", value_col="Fees", period="month", how="mean", horizon=6)
        self.assertNotIn(r["recommended"], ("naive", "seasonal_naive"))
        self.assertGreater(r["backtest"]["origins"], 2)
        self.assertEqual(len(r["forecast"]), 6)
        self.assertEqual(r["forecast"][0]["period"], "2027-01")
        last = 1000 + 20 * 47
        self.assertAlmostEqual(r["forecast"][0]["point"], last + 20, delta=60)
        self.assertEqual(r["recommended"].startswith("holt_winters"), True)
        for f in r["forecast"]:
            self.assertLessEqual(f["lower"], f["point"])
            self.assertGreaterEqual(f["upper"], f["point"])
            self.assertLessEqual(f["lower"], f["lower80"] + 1e-9)

    def test_ANA014_forecast_is_exactly_reproducible(self):
        a = forecast.forecast_frame(monthly_frame(36), date_col="Date", value_col="Fees", period="month", how="mean", horizon=4)
        b = forecast.forecast_frame(monthly_frame(36), date_col="Date", value_col="Fees", period="month", how="mean", horizon=4)
        self.assertEqual([f["point"] for f in a["forecast"]], [f["point"] for f in b["forecast"]])
        self.assertEqual([f["lower"] for f in a["forecast"]], [f["lower"] for f in b["forecast"]])

    def test_ANA014_intervals_widen_with_horizon(self):
        r = forecast.forecast_frame(monthly_frame(36, noise=40), date_col="Date", value_col="Fees", period="month", how="mean", horizon=12)
        widths = [f["upper"] - f["lower"] for f in r["forecast"]]
        self.assertGreater(widths[-1], widths[0] * 0.9)

    def test_ANA014_each_method_reproduces_a_known_pattern(self):
        flat = [50.0] * 12
        self.assertEqual(forecast.Naive().fit(flat).predict(2), [50.0, 50.0])
        lin = [10.0 + 2 * i for i in range(12)]
        self.assertAlmostEqual(forecast.LinearTrend().fit(lin).predict(1)[0], 34.0, 8)
        self.assertAlmostEqual(forecast.Drift().fit(lin).predict(2)[1], 36.0, 8)
        seas = [10, 20, 30, 40] * 4
        self.assertEqual(forecast.SeasonalNaive(4).fit(seas).predict(4), [10, 20, 30, 40])
        hw = forecast.ETS("add", "add", 4).fit([v + i for i, v in enumerate(seas)])
        p = hw.predict(4)
        self.assertAlmostEqual(p[0], 10 + 16, delta=3)
        self.assertAlmostEqual(p[3], 40 + 19, delta=3)

    def test_ANA014_metrics_definitions(self):
        m = forecast.metrics([10, 20, 30], [12, 18, 33], scale=2.0)
        self.assertAlmostEqual(m["mae"], (2 + 2 + 3) / 3)
        self.assertAlmostEqual(m["rmse"], math.sqrt((4 + 4 + 9) / 3))
        self.assertAlmostEqual(m["mase"], m["mae"] / 2.0)
        self.assertAlmostEqual(m["mape"], 100 * (2 / 10 + 2 / 20 + 3 / 30) / 3)

    def test_ANA014_short_series_and_bad_horizon_are_refused(self):
        with self.assertRaises(ValidationError):
            forecast.forecast_series([1, 2, 3, 4, 5], horizon=2)
        with self.assertRaises(ValidationError):
            forecast.forecast_series(list(range(30)), horizon=0)
        with self.assertRaises(ValidationError):
            forecast.forecast_series(list(range(30)), horizon=500)
        with self.assertRaises(ValidationError) as cm:
            forecast.forecast_series(list(range(30)), horizon=3, methods=["magic"])
        self.assertIn("available", str(cm.exception.detail))

    def test_ANA014_hugging_face_forecaster_is_optional_and_honest_when_absent(self):
        info = forecast.HFTimeSeriesForecaster.availability(hub=None)
        self.assertFalse(info["available"])
        self.assertIn("pip install chronos-forecasting torch", info["activate"])
        with self.assertRaises(DependencyMissing):
            forecast.HFTimeSeriesForecaster(hub=None).fit([1.0] * 20)

    def test_ANA014_hf_model_enters_the_same_backtest_when_available(self):
        class FakeHF(forecast.Model):
            name = "hf_chronos"
            def fit(self, y):
                self.last, self._res, self.params = y[-1], [0.0], {"fake": True}
                return self
            def predict(self, h):
                return [self.last] * h
        r = forecast.forecast_series([100 + i for i in range(36)], horizon=3, hf=FakeHF())
        self.assertIn("hf_chronos", r["backtest"]["scores"])


class TimeApi(AnaBase):
    def test_ANA012_trend_endpoint_on_fee_receipts(self):
        did = self.upload_fees()
        r = self.res(did, "/trend", {"date_col": "Date", "value_col": "Amount", "period": "month", "how": "sum"})
        self.assertLess(r["mann_kendall"]["p"], 1e-6)
        self.assertEqual(r["seasonality"]["peak_position"], 12)
        self.assertEqual(r["n_points"], 36)

    def test_ANA014_forecast_endpoint_and_models_catalogue(self):
        did = self.upload_fees()
        out = self.go(did, "/forecast", {"date_col": "Date", "value_col": "Amount", "period": "month", "how": "sum", "horizon": 6})
        r = out["result"]
        self.assertEqual(len(r["forecast"]), 6)
        self.assertEqual(r["forecast"][0]["period"], "2026-01")
        self.assertTrue(out["deterministic"])
        models = self.c["student"].get("/ana/forecast/models")["json"]["data"]
        self.assertIn("holt_winters_add", models["classical"])
        self.assertFalse(models["huggingface"]["available"])
        st_ = self.c["student"].get("/ana/status")["json"]["data"]
        self.assertFalse(st_["hf_timeseries"]["available"])

    def test_ANA014_hf_request_without_installation_is_a_clear_503(self):
        did = self.upload_fees()
        r = self.c["student"].post(f"/ana/datasets/{did}/forecast", {"date_col": "Date", "value_col": "Amount", "period": "month", "how": "sum", "use_hf": True})
        self.assertEqual(r["status"], 503, r["json"])
        self.assertIn("download_models.py", r["json"]["error"]["detail"]["install"])

    def test_ANA013_compare_endpoints(self):
        did = self.upload(rows=student_rows(dirty=False))
        r = self.res(did, "/compare/groups", {"value": "Score", "by": "Campus"})
        self.assertTrue(r["significant"])
        p = self.res(did, "/compare/proportions", {"outcome": "Gender", "by": "Campus", "success": "Female"})
        self.assertIn("test", p)
        b = self.res(did, "/compare/benchmark", {"value": "Score", "entity_col": "Campus", "entity": "Nairobi"})
        self.assertEqual(b["rank"], 1)
        c = self.res(did, "/compare/periods", {"value": "Fees Paid", "date_col": "Joined", "period_a": ["2025-01-01", "2025-06-30"], "period_b": ["2025-07-01", "2025-12-31"]})
        self.assertIn("change", c)
        bad = self.go(did, "/compare/periods", {"value": "Fees Paid", "date_col": "Joined", "period_a": ["2025-01-01"], "period_b": ["x", "y"]}, expect=422)
        self.assertIn("period_a", bad["error"]["message"])


if __name__ == "__main__":
    unittest.main()
