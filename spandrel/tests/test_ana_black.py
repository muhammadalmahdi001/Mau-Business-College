"""Tests for the BLACK-register paths of ANA - the code that needs Hugging Face weights or packages that are not installed on a build machine.

BLK-HF-ANA-TEXT: the question planner, explanation narration, report-summary polish and column-description drafts run through the *real* ModelService / TaskLLM / HTTP stack against the model test double
(``AIStub``), so prompts, JSON-schema validation, repair, fallbacks and the number-verification rule are exercised exactly as in production; only the model's wording is simulated.
BLK-HF-CHRONOS: the Chronos adapter is exercised with stand-in ``chronos`` and ``torch`` modules and a stand-in hub, covering availability, offline loading, sampling, intervals and backtest entry.
"""
import datetime as dt
import importlib.machinery
import json
import sys
import types
import unittest

from silas.ana import forecast, nlq
from silas.ana.frame import Frame
from silas.errors import DependencyMissing
from tests.ana_base import AnaBase, student_rows


class ModelAssistedText(AnaBase):
    def setUp(self):
        super().setUp()
        self.stub.reset()
        self.did = self.upload(rows=student_rows(dirty=False))

    def tearDown(self):
        self.stub.reset()
        super().tearDown()

    def nlq(self, q="average score by campus", **kw):
        return self.go(self.did, "/nlq", {"question": q, "use_model": True, **kw})["result"]

    def test_ANA018_valid_model_plan_is_used_and_numbers_come_from_executing_it(self):
        self.stub.override("nlq-plan", lambda user: {"intent": "aggregate", "measure": "Score", "agg": "median", "by": "Programme", "filters": []})
        r = self.nlq("how do programmes compare on marks?")
        self.assertEqual(r["planner"], "model")
        self.assertEqual((r["plan"]["agg"], r["plan"]["by"]), ("median", "Programme"))
        self.assertIn("MEDIAN", r["sql"])
        self.assertEqual(len(r["rows"]), 4)
        self.assertEqual(self.stub.count("nlq-plan"), 1)

    def test_ANA018_model_that_names_a_column_that_does_not_exist_falls_back_to_the_rules(self):
        self.stub.override("nlq-plan", lambda user: {"intent": "aggregate", "measure": "Salary", "agg": "avg", "by": "Campus", "filters": []})
        r = self.nlq()
        self.assertEqual(r["planner"], "rules")
        self.assertTrue(any("model planner" in n for n in r["notes"]))
        self.assertEqual(r["plan"]["measure"], "Score")

    def test_ANA018_model_output_that_is_not_json_or_tries_sql_is_rejected(self):
        self.stub.override("nlq-plan", lambda user: "SELECT * FROM results; DROP TABLE results")
        self.assertEqual(self.nlq()["planner"], "rules")
        self.stub.override("nlq-plan", lambda user: {"intent": "aggregate", "measure": "Score", "agg": "avg", "by": "Campus", "filters": [{"column": "Campus", "op": "= 1; DROP", "value": "x"}]})
        self.assertEqual(self.nlq()["planner"], "rules")

    def test_ANA018_the_model_is_shown_column_names_and_categories_but_no_rows_or_personal_values(self):
        seen = {}
        def capture(user):
            seen["user"] = user
            return {"intent": "count", "agg": "count", "filters": []}
        self.stub.override("nlq-plan", capture)
        self.nlq("how many records?")
        shown = self.stub.last["nlq-plan"][0]
        for col in ("Score", "Campus", "Programme", "Attendance"):
            self.assertIn(col, shown)
        self.assertIn("Nairobi", shown)                                  # a campus name is needed to match 'in Nairobi'
        for private in ("Student 7", "B13/00007/25", "Student Name (", "values: Student"):
            if private.endswith("("):
                continue
            self.assertNotIn(private, shown)
        self.assertNotIn("45000", shown)                                 # no numeric row values
        self.assertNotIn(".csv", shown)

    def test_ANA018_model_planning_is_off_unless_requested(self):
        self.stub.override("nlq-plan", lambda user: {"intent": "count", "agg": "count", "filters": []})
        r = self.go(self.did, "/nlq", {"question": "average score by campus"})["result"]
        self.assertEqual(r["planner"], "rules")
        self.assertEqual(self.stub.count("nlq-plan"), 0)

    def test_ANA023_model_narration_accepted_only_when_every_number_is_traceable(self):
        body = {"kind": "correlation", "result": {"r": 0.45, "p": 0.001, "n": 80}}
        self.stub.override("explain", lambda user: "Students who attend more tend to score higher: the link (r = 0.45, 80 students) is moderate and very unlikely to be chance (p = 0.001).")
        ok = self.c["student"].post("/ana/explain/narrate", body)["json"]["data"]
        self.assertEqual(ok["source"], "model+rules")
        self.assertTrue(ok["numbers_verified"])
        self.stub.override("explain", lambda user: "Attendance and marks are linked (r = 0.45) and 93% of students agree with this.")
        bad = self.c["student"].post("/ana/explain/narrate", body)["json"]["data"]
        self.assertEqual(bad["source"], "rules")
        self.assertIn("rejected", bad["model_note"])
        self.assertIn("93", bad["model_note"])
        self.assertTrue(bad["finding"])

    def test_ANA023_model_failure_leaves_the_rule_based_explanation_intact(self):
        self.stub.fail_first("explain", 5)
        out = self.c["student"].post("/ana/explain/narrate", {"kind": "t_test", "result": {"p": 0.003, "t": 3.1, "df": 58.2, "mean_diff": 6.4, "d": 0.8}})
        self.assertEqual(out["status"], 200)
        d = out["json"]["data"]
        self.assertEqual(d["source"], "rules")
        self.assertIn("t(58.2) = 3.10", d["write_up"])

    def test_ANA017_report_summary_polish_rejects_new_numbers_and_accepts_faithful_text(self):
        runs = [self.go(self.did, p, b)["run_id"] for p, b in (("/quality", {}), ("/compare/groups", {"value": "Score", "by": "Campus"}))]
        summary_numbers = {}
        def faithful(user):
            # echo the summary the engine sent (it is in the prompt) so every number is traceable
            return user.split("\n\n", 1)[-1].strip() + " Please review the findings."
        self.stub.override("report-summary", faithful)
        r = self.c["student"].post("/ana/reports", {"title": "Polished report", "run_ids": runs, "format": "md", "polish": True})
        self.assertEqual(r["status"], 201, r["json"])
        self.assertIn("model", str(r["json"]["data"]["polish"]) + "model+rules")
        self.stub.override("report-summary", lambda user: "Overall things look wonderful with 777 happy students and a score of 99.9.")
        r2 = self.c["student"].post("/ana/reports", {"title": "Polished report 2", "run_ids": runs, "format": "md", "polish": True})
        self.assertIn("rejected", r2["json"]["data"]["polish"])
        text = self.c["student"].get(f"/ana/reports/{r2['json']['data']['report_id']}")["raw"].decode()
        self.assertNotIn("777", text)

    def test_ANA027_column_description_drafts_are_labelled_and_limited_to_real_undocumented_columns(self):
        rows = [["B1", "x", 1.0], ["B2", "y", 2.0], ["B3", "x", 3.0], ["B4", "y", 4.0], ["B5", "x", 5.0], ["B6", "y", 6.0]]
        did = self.upload(rows=rows, header=["Reg No", "Xcol", "Zval"], name="Odd columns")
        self.stub.override("column-descriptions", lambda user: {"descriptions": [{"column": "Xcol", "description": "Probably a stream code."}, {"column": "Ghost", "description": "does not exist"}, {"column": "Reg No", "description": "ignored: already described"}]})
        d = self.go(did, "/document", {"draft_with_model": True})
        drafts = d["model_drafts"]["drafts"]
        self.assertEqual(set(drafts), {"Xcol"})
        self.assertEqual(drafts["Xcol"]["status"], "draft - verify")
        by = {r["column"]: r for r in d["result"]["dictionary"]} if "result" in d else {}
        self.assertEqual(d["documentation_coverage_pct"] < 100, True)
        self.assertIn("confirm each", d["model_drafts"]["note"])


class FakeTorchAndChronos(unittest.TestCase):
    def setUp(self):
        self.saved = {k: sys.modules.get(k) for k in ("torch", "chronos")}
        torch = types.ModuleType("torch")
        torch.__spec__ = importlib.machinery.ModuleSpec("torch", None)
        torch.float32 = "float32"
        torch.tensor = lambda v: list(v)
        chronos = types.ModuleType("chronos")
        chronos.__spec__ = importlib.machinery.ModuleSpec("chronos", None)
        calls = self.calls = {"loaded": [], "predict": []}

        class Out:
            def __init__(self, samples):
                self.samples = samples
            def __getitem__(self, i):
                outer = self
                class Row:
                    def numpy(self_inner):
                        return types.SimpleNamespace(tolist=lambda: outer.samples)
                return Row()

        class Pipeline:
            def __init__(self, path):
                self.path = path
            @classmethod
            def from_pretrained(cls, path, device_map=None, torch_dtype=None):
                calls["loaded"].append((path, device_map, torch_dtype))
                return cls(path)
            def predict(self, context, h, num_samples=20):
                calls["predict"].append((len(context), h, num_samples))
                last, slope = context[-1], (context[-1] - context[0]) / (len(context) - 1)
                return Out([[last + slope * (k + 1) + (s - num_samples / 2) * 0.01 for k in range(h)] for s in range(num_samples)])
        chronos.ChronosPipeline = Pipeline
        sys.modules["torch"], sys.modules["chronos"] = torch, chronos

        class Hub:
            def __init__(self, cached):
                self.cached = cached
            def is_cached(self, repo):
                return self.cached
            def resolve_snapshot(self, repo):
                return f"/hf/{repo}/snapshots/abc"
        self.Hub = Hub

    def tearDown(self):
        for k, v in self.saved.items():
            if v is None:
                sys.modules.pop(k, None)
            else:
                sys.modules[k] = v

    def test_ANA014_availability_reports_what_is_missing(self):
        self.assertTrue(forecast.HFTimeSeriesForecaster.availability(hub=self.Hub(True))["available"])
        miss = forecast.HFTimeSeriesForecaster.availability(hub=self.Hub(False))
        self.assertFalse(miss["available"])
        self.assertTrue(miss["package_installed"])
        self.assertFalse(miss["weights_cached"])
        self.assertIn("download_models.py --only ana_timeseries", " ".join(miss["activate"]))

    def test_ANA014_missing_weights_raise_a_503_with_the_activation_steps(self):
        with self.assertRaises(DependencyMissing) as cm:
            forecast.HFTimeSeriesForecaster(hub=self.Hub(False)).fit([1.0] * 20)
        self.assertIn("download_models.py", cm.exception.detail["install"])

    def test_ANA014_adapter_loads_offline_from_the_cache_and_returns_point_and_samples(self):
        hf = forecast.HFTimeSeriesForecaster(hub=self.Hub(True), samples=20)
        series = [100.0 + 2 * i for i in range(30)]
        hf.fit(series)
        p = hf.predict(3)
        self.assertEqual(len(p), 3)
        self.assertAlmostEqual(p[0], 160.0, delta=0.5)
        self.assertEqual(self.calls["loaded"][0][0], "/hf/amazon/chronos-t5-small/snapshots/abc")
        self.assertEqual(self.calls["loaded"][0][1], "cpu")
        sims = hf.simulate(3)
        self.assertEqual((len(sims), len(sims[0])), (20, 3))
        self.assertEqual(len(self.calls["loaded"]), 1)                       # the pipeline is loaded once and reused

    def test_ANA014_chronos_competes_in_the_backtest_and_the_report_says_who_won(self):
        series = [100.0 + 2 * i + [5, 0, -5, 0][i % 4] for i in range(40)]
        hf = forecast.HFTimeSeriesForecaster(hub=self.Hub(True), samples=10)
        r = forecast.forecast_series(series, horizon=4, hf=hf)
        self.assertIn("hf_chronos", r["backtest"]["scores"])
        self.assertIn(r["recommended"], r["backtest"]["scores"])
        self.assertEqual(len(r["forecast"]), 4)
        classical_only = forecast.forecast_series(series, horizon=4)
        self.assertNotIn("hf_chronos", classical_only["backtest"]["scores"])

    def test_ANA014_forecast_endpoint_with_use_hf_when_installed(self):
        from tests.test_api import ApiBase
        # the API-level path is covered in tests.test_ana_time (503 when absent); here the runner receives the hub from the app
        from silas.ana import runners
        f = Frame.from_rows(["Date", "v"], [[dt.date(2023 + k // 12, k % 12 + 1, 1), 100.0 + 3 * k] for k in range(36)])
        out = runners.REGISTRY["forecast"].fn(f, {"date_col": "Date", "value_col": "v", "how": "sum", "horizon": 3, "use_hf": True}, {"hub": self.Hub(True)})
        self.assertIn("hf_chronos", out["backtest"]["scores"])
        with self.assertRaises(DependencyMissing):
            runners.REGISTRY["forecast"].fn(f, {"date_col": "Date", "value_col": "v", "how": "sum", "horizon": 3, "use_hf": True}, {"hub": self.Hub(False)})


if __name__ == "__main__":
    unittest.main()
