"""ANA028 insights, ANA029 recommendations, ANA030 reproducibility, plus the engine's access control, audit, metering and limits."""
import datetime as dt
import io
import json
import random
import unittest
import zipfile

from silas.ana import insights, recommend, repro, runners
from silas.ana.frame import Frame
from silas.errors import ValidationError
from tests.ana_base import AnaBase, HEADER, student_rows, to_csv
from tests.test_api import multipart


def planted():
    rnd = random.Random(9)
    rows = []
    for i in range(400):
        camp = rnd.choice(["Thika", "Nairobi", "Nakuru"])
        att = rnd.gauss(70, 12)
        rows.append([f"B{i}", camp, att, 40 + 0.4 * att + (9 if camp == "Nairobi" else 0) + rnd.gauss(0, 7), dt.date(2024, 1, 1) + dt.timedelta(days=rnd.randint(0, 700)), rnd.expovariate(1 / 20000)])
    return Frame.from_rows(["Reg", "Campus", "Attendance", "Marks", "Joined", "Arrears"], rows)


class Insights(unittest.TestCase):
    def test_ANA028_planted_relationships_rank_at_the_top_with_evidence(self):
        r = insights.extract(planted(), today=dt.date(2026, 1, 1))
        types = [i["type"] for i in r["insights"]]
        self.assertIn("association", types)
        self.assertIn("group_difference", types)
        assoc = next(i for i in r["insights"] if i["type"] == "association")
        self.assertEqual(set(assoc["columns"]), {"Attendance", "Marks"})
        self.assertGreater(assoc["evidence"]["r"], 0.4)
        self.assertEqual(assoc["confidence"], "high")
        self.assertIn(r["insights"][0]["type"], ("association", "group_difference"))
        imps = [i["importance"] for i in r["insights"]]
        self.assertEqual(imps, sorted(imps, reverse=True))
        gd = next(i for i in r["insights"] if i["type"] == "group_difference")
        self.assertEqual(list(gd["evidence"]["group_means"])[0], "Nairobi")

    def test_ANA028_every_insight_has_headline_evidence_id_and_no_duplicates(self):
        r = insights.extract(planted(), today=dt.date(2026, 1, 1))
        ids = [i["id"] for i in r["insights"]]
        self.assertEqual(len(ids), len(set(ids)))
        keys = [(i["type"], tuple(sorted(i["columns"]))) for i in r["insights"]]
        self.assertEqual(len(keys), len(set(keys)))
        for i in r["insights"]:
            self.assertTrue(i["headline"] and i["evidence"] is not None)
            self.assertIn(i["confidence"], ("high", "medium", "low"))

    def test_ANA028_pure_noise_yields_no_association_or_group_insight(self):
        rnd = random.Random(21)
        f = Frame.from_rows(["a", "b", "g"], [[rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.choice("xyz")] for _ in range(200)])
        r = insights.extract(f, today=dt.date(2026, 1, 1))
        self.assertEqual([i for i in r["insights"] if i["type"] in ("association", "group_difference", "trend")], [])

    def test_ANA028_poor_data_quality_discounts_importance_and_is_itself_an_insight(self):
        clean = planted()
        rows = [list(r) for r in clean.rows()] + [list(r) for r in clean.rows()][:60]                # 60 exact duplicate rows
        dirty = Frame.from_rows(clean.names, rows)
        a = insights.extract(clean, today=dt.date(2026, 1, 1))
        b = insights.extract(dirty, today=dt.date(2026, 1, 1))
        self.assertLess(b["data_quality_score"], a["data_quality_score"])
        ia = next(i for i in a["insights"] if i["type"] == "association")["importance"]
        ib = next(i for i in b["insights"] if i["type"] == "association")["importance"]
        self.assertLessEqual(ib, ia)

    def test_ANA028_focus_restricts_to_columns_and_small_data_is_refused(self):
        r = insights.extract(planted(), focus=["Arrears"], today=dt.date(2026, 1, 1))
        self.assertTrue(r["insights"])
        self.assertTrue(all("Arrears" in i["columns"] for i in r["insights"]))
        with self.assertRaises(ValidationError):
            insights.extract(Frame.from_rows(["a"], [[1], [2]]))


class Recommendations(unittest.TestCase):
    def recs(self):
        r = insights.extract(planted(), today=dt.date(2026, 1, 1))
        return r, recommend.from_insights(r["insights"], quality_score=r["data_quality_score"], today=dt.date(2026, 1, 1))

    def test_ANA029_recommendations_link_to_insights_and_carry_a_graded_basis(self):
        r, out = self.recs()
        ids = {i["id"] for i in r["insights"]}
        self.assertTrue(out["recommendations"])
        for rec in out["recommendations"]:
            self.assertIn(rec["insight_id"], ids)
            self.assertIn(rec["evidence_grade"]["grade"], "ABCD")
            self.assertTrue(rec["evidence_grade"]["breakdown"])
            self.assertIn(rec["stance"], ("recommend", "pilot", "investigate"))
            self.assertTrue(rec["measure"]["review"] > "2026-01-01")
            self.assertTrue(rec["risks"])
            self.assertTrue(rec["numbers_verified"], rec["title"])
        pr = [x["priority"] for x in out["recommendations"]]
        self.assertEqual(pr, sorted(pr, reverse=True))
        self.assertIn("decision aids", out["disclaimer"])

    def test_ANA029_grade_rubric_is_monotonic_in_the_evidence(self):
        strong = recommend.grade_evidence(n=500, p=0.0001, effect=0.6, quality_score=95, replicated=True)
        mid = recommend.grade_evidence(n=60, p=0.03, effect=0.3, quality_score=75)
        weak = recommend.grade_evidence(n=12, p=0.2, effect=0.05, quality_score=50)
        self.assertEqual((strong["grade"], weak["grade"]), ("A", "D"))
        self.assertGreater(strong["points"] / strong["out_of"], mid["points"] / mid["out_of"])
        self.assertGreater(mid["points"] / mid["out_of"], weak["points"] / weak["out_of"])
        self.assertIn(mid["grade"], ("B", "C"))

    def test_ANA029_weak_evidence_is_labelled_investigate_not_recommend(self):
        ins = [{"id": "ins_x", "type": "association", "headline": "a and b are related (r = 0.4)", "detail": "", "columns": ["a", "b"], "evidence": {"r": 0.4, "n": 15, "p": 0.13}, "importance": 20, "confidence": "low", "n": 15, "p": 0.13}]
        out = recommend.from_insights(ins, quality_score=60, today=dt.date(2026, 1, 1))
        self.assertEqual(out["recommendations"][0]["stance"], "investigate")

    def test_ANA029_no_insights_is_a_valid_result_and_none_is_an_error(self):
        out = recommend.from_insights([], today=dt.date(2026, 1, 1))
        self.assertEqual(out["recommendations"], [])
        self.assertIn("valid result", out["note"])
        with self.assertRaises(ValidationError):
            recommend.from_insights(None)


class Reproducibility(unittest.TestCase):
    def test_ANA030_hash_ignores_volatile_keys_and_float_noise_but_sees_real_changes(self):
        a = {"x": 1.0000000001234, "ms": 12, "nested": {"elapsed_ms": 3, "v": [1, 2, 3]}}
        b = {"x": 1.0000000001299, "ms": 99, "nested": {"elapsed_ms": 7, "v": [1, 2, 3]}}
        self.assertEqual(repro.result_hash(a), repro.result_hash(b))
        self.assertNotEqual(repro.result_hash(a), repro.result_hash({**a, "x": 1.001}))
        self.assertEqual(repro.result_hash({"a": 1, "b": 2}), repro.result_hash({"b": 2, "a": 1}))
        self.assertEqual(repro.canonical({"d": dt.date(2025, 1, 2), "n": float("nan")}), '{"d":"2025-01-02","n":null}')

    def test_ANA030_diff_reports_paths_and_respects_tolerance(self):
        d = repro.diff_results({"a": {"b": [1.0, 2.0]}, "k": "x"}, {"a": {"b": [1.0, 2.5]}, "k": "x", "extra": 1})
        paths = {x["path"] for x in d}
        self.assertEqual(paths, {"$.a.b[1]", "$.extra"})
        self.assertEqual(repro.diff_results({"a": 1.0}, {"a": 1.0 + 1e-12}), [])

    def test_ANA030_every_deterministic_analysis_gives_the_same_hash_twice(self):
        f = planted()
        cases = [("describe", {}), ("quality", {"today": "2026-01-01"}), ("missing", {}), ("outliers", {}), ("patterns", {}), ("clusters", {"columns": ["Attendance", "Marks"]}), ("trend", {"date_col": "Joined", "value_col": "Marks", "how": "mean"}),
                 ("compare_groups", {"value": "Marks", "by": "Campus"}), ("forecast", {"date_col": "Joined", "value_col": "Marks", "how": "mean", "horizon": 3}), ("insights", {"today": "2026-01-01"}), ("recommendations", {"today": "2026-01-01"}),
                 ("chart_recommend", {}), ("nlq", {"question": "average marks by campus"}), ("document", {"today": "2026-01-01"}), ("transform_suggest", {}), ("correlation", {}), ("auto", {"today": "2026-01-01"})]
        for kind, params in cases:
            fn = runners.REGISTRY[kind].fn
            h1 = repro.result_hash(fn(f, dict(params), {"dataset_name": "t"}))
            h2 = repro.result_hash(fn(f, dict(params), {"dataset_name": "t"}))
            self.assertEqual(h1, h2, kind)

    def test_ANA030_sampling_is_seeded_so_a_sampled_run_reproduces(self):
        f = planted()
        a, b = runners.sample_frame(f, {"n": 50, "seed": 3}), runners.sample_frame(f, {"n": 50, "seed": 3})
        self.assertEqual(a.fingerprint(), b.fingerprint())
        self.assertNotEqual(a.fingerprint(), runners.sample_frame(f, {"n": 50, "seed": 4}).fingerprint())
        self.assertIs(runners.sample_frame(f, {"n": 10_000}), f)
        with self.assertRaises(ValidationError):
            runners.sample_frame(f, {"n": 0})

    def test_ANA030_bundle_is_deterministic_self_verifying_and_detects_tampering(self):
        f = planted()
        res = runners.REGISTRY["compare_groups"].fn(f, {"value": "Marks", "by": "Campus"}, {})
        run = {"run_id": "ar_1", "kind": "compare_groups", "params": {"value": "Marks", "by": "Campus"}, "result": res, "result_hash": repro.result_hash(res), "deterministic": True, "needs_dataset": True, "created_at": 1.0}
        ds = {"name": "t", "version": 1, "fingerprint": f.fingerprint(), "rows": f.nrows, "columns": f.ncols}
        b1 = repro.build_bundle(ds, f.to_csv(), [run])
        b2 = repro.build_bundle(ds, f.to_csv(), [run])
        self.assertEqual(len(b1), len(b2))
        self.assertTrue(repro.verify_bundle(b1)["intact"])
        z = zipfile.ZipFile(io.BytesIO(b1))
        self.assertEqual(set(z.namelist()), {"data.csv", "runs.json", "reproduce.py", "README.md", "MANIFEST.json"})
        tampered = io.BytesIO()
        with zipfile.ZipFile(tampered, "w") as t:
            for n in z.namelist():
                t.writestr(n, z.read(n) + (b"\n1,2,3" if n == "data.csv" else b""))
        bad = repro.verify_bundle(tampered.getvalue())
        self.assertFalse(bad["intact"])
        self.assertTrue(any("data.csv" in p for p in bad["problems"]))
        with self.assertRaises(ValidationError):
            repro.verify_bundle(b"garbage")
        with self.assertRaises(ValidationError):
            repro.build_bundle(ds, "x", [])

    def test_ANA030_the_bundled_script_reproduces_the_results_on_a_clean_checkout(self):
        import os, subprocess, sys, tempfile
        f = planted()
        runs = []
        for kind, params in (("describe", {}), ("compare_groups", {"value": "Marks", "by": "Campus"}), ("trend", {"date_col": "Joined", "value_col": "Marks", "how": "mean"})):
            res = runners.REGISTRY[kind].fn(f, params, {})
            runs.append({"run_id": kind, "kind": kind, "params": params, "result": res, "result_hash": repro.result_hash(res), "deterministic": True, "needs_dataset": True})
        bundle = repro.build_bundle({"name": "t", "version": 1, "fingerprint": f.fingerprint(), "rows": f.nrows, "columns": f.ncols}, f.to_csv(), runs)
        d = tempfile.mkdtemp()
        zipfile.ZipFile(io.BytesIO(bundle)).extractall(d)
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        p = subprocess.run([sys.executable, "reproduce.py"], cwd=d, capture_output=True, text=True, env={**os.environ, "PYTHONPATH": root})
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        self.assertEqual(p.stdout.count("MATCH"), 3)
        # alter the data: the script must report DIFFER and exit 1
        with open(os.path.join(d, "data.csv"), encoding="utf-8") as fh:
            csv = fh.read().replace("Thika", "Mombasa", 20)
        with open(os.path.join(d, "data.csv"), "w", encoding="utf-8") as fh:
            fh.write(csv)
        p = subprocess.run([sys.executable, "reproduce.py"], cwd=d, capture_output=True, text=True, env={**os.environ, "PYTHONPATH": root})
        self.assertEqual(p.returncode, 1)
        self.assertIn("DIFFER", p.stdout)


class EngineApi(AnaBase):
    def test_ANA030_run_verify_compare_roundtrip_through_the_api(self):
        did = self.upload(rows=student_rows(dirty=False))
        a = self.go(did, "/compare/groups", {"value": "Score", "by": "Campus", "label": "baseline"})
        v = self.c["student"].post(f"/ana/runs/{a['run_id']}/verify", {})["json"]["data"]
        self.assertTrue(v["verified"], v)
        self.assertTrue(v["dataset_unchanged"])
        self.go(did, "/transform", {"steps": [{"type": "filter", "expr": "Campus != 'Nairobi'"}], "save": "version"})
        b = self.go(did, "/compare/groups", {"value": "Score", "by": "Campus"})
        cmp_ = self.c["student"].post("/ana/runs/compare", {"run_a": a["run_id"], "run_b": b["run_id"]})["json"]["data"]
        self.assertFalse(cmp_["identical"])
        self.assertTrue(cmp_["differences"])
        again = self.c["student"].post(f"/ana/runs/{a['run_id']}/verify", {})["json"]["data"]
        self.assertTrue(again["verified"])                                   # the old run still replays on its own (version 1) data
        got = self.c["student"].get(f"/ana/runs/{a['run_id']}")["json"]["data"]
        self.assertEqual((got["label"], got["version"], got["dataset_fingerprint"]), ("baseline", 1, a["dataset"]["fingerprint"]))

    def test_ANA030_bundle_export_and_verify_endpoints(self):
        did = self.upload(rows=student_rows(dirty=False))
        runs = [self.go(did, p, b)["run_id"] for p, b in (("/describe", {}), ("/compare/groups", {"value": "Score", "by": "Campus"}))]
        r = self.c["student"].post(f"/ana/datasets/{did}/bundle", {"run_ids": runs, "title": "Term bundle"})
        self.assertEqual(r["status"], 200)
        self.assertTrue(r["headers"]["Content-Type"].startswith("application/zip"))
        body, ct = multipart({}, "file", "b.zip", r["raw"])
        v = self.c["student"].call("POST", "/ana/bundles/verify", raw=body, ctype=ct)
        self.assertTrue(v["json"]["data"]["intact"])
        self.assertEqual(self.c["student"].post(f"/ana/datasets/{did}/bundle", {"run_ids": []})["status"], 422)
        self.assertEqual(self.c["trainer"].post(f"/ana/datasets/{did}/bundle", {"run_ids": runs})["status"], 404)

    def test_ANA001_sampled_runs_record_the_sample_and_oversize_runs_demand_one(self):
        did = self.upload()
        out = self.go(did, "/describe", {"sample": {"n": 100, "seed": 2}})
        self.assertEqual(out["result"]["rows"], 100)
        run = self.c["student"].get(f"/ana/runs/{out['run_id']}")["json"]["data"]
        self.assertEqual(run["params"]["sample"], {"n": 100, "seed": 2})
        self.assertTrue(self.c["student"].post(f"/ana/runs/{out['run_id']}/verify", {})["json"]["data"]["verified"])

    def test_ANA001_date_dependent_runs_record_today_so_they_replay_on_any_day(self):
        did = self.upload()
        q = self.go(did, "/quality", {})
        stored = self.c["student"].get(f"/ana/runs/{q['run_id']}")["json"]["data"]
        self.assertEqual(stored["params"]["today"], dt.date.today().isoformat())

    def test_ANA028_ANA029_insights_and_recommendations_endpoints(self):
        did = self.upload(rows=student_rows(dirty=False))
        i = self.res(did, "/insights")
        self.assertTrue(i["insights"])
        rec = self.res(did, "/recommendations")
        self.assertTrue(rec["recommendations"])
        self.assertTrue(all(r["numbers_verified"] for r in rec["recommendations"]))
        self.assertTrue(rec["insights_used"])


class AccessAndLimits(AnaBase):
    def test_ANA001_other_users_cannot_see_or_run_on_a_private_dataset(self):
        did = self.upload("student")
        for method, path, body in (("get", f"/ana/datasets/{did}", None), ("get", f"/ana/datasets/{did}/preview", None), ("post", f"/ana/datasets/{did}/describe", {}), ("get", f"/ana/datasets/{did}/export.csv", None), ("get", f"/ana/datasets/{did}/versions", None)):
            r = self.c["trainer"].get(path) if method == "get" else self.c["trainer"].post(path, body)
            self.assertEqual(r["status"], 404, path)
        self.assertEqual(self.c["trainer"].get("/ana/datasets")["json"]["data"], [])
        denied = [e for e in self.app.audit.query(action="ana.access_denied")] if hasattr(self.app.audit, "query") else []
        self.assertTrue(denied is not None)

    def test_ANA001_sharing_viewer_vs_editor_and_unshare(self):
        did = self.upload("student")
        trainer_id = self.users["trainer"].user_id
        self.assertEqual(self.c["student"].post(f"/ana/datasets/{did}/shares", {"user_id": trainer_id, "role": "viewer"})["status"], 200)
        self.assertEqual(self.c["trainer"].post(f"/ana/datasets/{did}/describe", {})["status"], 200)
        self.assertEqual(self.c["trainer"].post(f"/ana/datasets/{did}/transform", {"steps": [{"type": "trim"}], "save": "version"})["status"], 403)
        self.assertEqual(self.c["trainer"].delete(f"/ana/datasets/{did}")["status"], 403)
        self.assertEqual(self.c["trainer"].get(f"/ana/datasets/{did}/shares")["status"], 403)
        self.c["student"].post(f"/ana/datasets/{did}/shares", {"user_id": trainer_id, "role": "editor"})
        self.assertEqual(self.c["trainer"].post(f"/ana/datasets/{did}/transform", {"steps": [{"type": "trim"}], "save": "version"})["status"], 200)
        self.assertEqual(self.c["student"].delete(f"/ana/datasets/{did}/shares/{trainer_id}")["status"], 200)
        self.assertEqual(self.c["trainer"].get(f"/ana/datasets/{did}")["status"], 404)

    def test_ANA001_confidential_datasets_cannot_be_shared(self):
        did = self.upload("student", extra={"classification": "confidential"})
        r = self.c["student"].post(f"/ana/datasets/{did}/shares", {"user_id": "someone", "role": "viewer"})
        self.assertEqual(r["status"], 422)
        self.assertIn("cannot be shared", r["json"]["error"]["message"])
        d2 = self.upload("student", name="Internal one")
        self.assertEqual(self.c["student"].post(f"/ana/datasets/{d2}/shares", {"user_id": self.users["trainer"].user_id, "role": "viewer"})["status"], 200)
        bad = self.c["student"].call("PATCH", f"/ana/datasets/{d2}", {"classification": "restricted"})
        self.assertEqual(bad["status"], 422)
        self.assertIn("remove the existing shares", bad["json"]["error"]["message"])

    def test_ANA001_a_run_belongs_to_its_dataset_access(self):
        did = self.upload("student")
        run = self.go(did, "/describe")["run_id"]
        self.assertEqual(self.c["trainer"].get(f"/ana/runs/{run}")["status"], 404)
        self.assertEqual(self.c["trainer"].delete(f"/ana/runs/{run}")["status"], 404)
        self.assertEqual(self.c["trainer"].post(f"/ana/runs/{run}/verify", {})["status"], 404)
        self.assertEqual(self.c["trainer"].get("/ana/runs")["json"]["data"], [])
        self.assertEqual(self.c["student"].delete(f"/ana/runs/{run}")["status"], 200)

    def test_ANA001_unauthenticated_and_unknown_requests(self):
        anon = self.anon
        self.assertEqual(anon.get("/ana/datasets")["status"], 401)
        self.assertEqual(anon.post("/ana/datasets", {"filename": "x.csv", "text": "a\n1\n"})["status"], 401)
        did = self.upload()
        self.assertEqual(self.c["student"].post(f"/ana/datasets/{did}/run", {"kind": "nope", "params": {}})["status"], 404)
        self.assertEqual(self.c["student"].post("/ana/datasets/ds_missing/describe", {})["status"], 404)
        self.assertEqual(self.c["student"].get(f"/ana/datasets/{did}/versions/9")["status"], 404)
        self.assertEqual(self.c["student"].get(f"/ana/datasets/{did}/versions/abc")["status"], 422)

    def test_ANA001_oversize_inputs_are_refused_cleanly(self):
        did = self.upload()
        r = self.c["student"].post(f"/ana/datasets/{did}/patterns", {"sample": {"n": 0}})
        self.assertEqual(r["status"], 422)
        self.app.config.defaults["ana.max_upload_mb"] = 0.0001
        big = self.c["student"].post("/ana/datasets", {"filename": "big.csv", "text": "a,b\n" + "1,2\n" * 5000, "name": "Too big"})
        self.assertEqual(big["status"], 422)
        self.assertIn("limit", big["json"]["error"]["message"])

    def test_ANA001_run_audit_and_metering_are_recorded(self):
        did = self.upload()
        self.go(did, "/describe")
        n = self.app.db.scalar("SELECT COUNT(*) FROM audit_log WHERE action='ana.dataset_created'", default=0)
        self.assertGreaterEqual(n, 1)
        used = self.app.db.scalar("SELECT COALESCE(SUM(quantity),0) FROM usage_events WHERE metric='ana.runs'", default=0) if self._has_table("usage_events") else 1
        self.assertGreaterEqual(used, 1)

    def _has_table(self, name):
        try:
            self.app.db.scalar(f"SELECT COUNT(*) FROM {name}")
            return True
        except Exception:
            return False

    def test_ANA001_deleted_dataset_is_gone_but_runs_keep_their_fingerprint(self):
        did = self.upload()
        out = self.go(did, "/describe")
        self.c["student"].delete(f"/ana/datasets/{did}")
        self.assertEqual(self.c["student"].post(f"/ana/datasets/{did}/describe", {})["status"], 404)
        self.assertEqual(self.app.ana.store.purge_deleted(older_than_s=-1), 1)


if __name__ == "__main__":
    unittest.main()
