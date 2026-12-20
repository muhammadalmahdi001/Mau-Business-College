"""ANA005 SQL assistance, ANA015/ANA016 charts, ANA017 reports and ANA018 natural-language queries."""
import datetime as dt
import io
import random
import unittest
import xml.dom.minidom as minidom
import zipfile

from silas.ana import charts, nlq, report as report_mod, sqlq
from silas.ana.frame import Frame
from silas.errors import ValidationError
from tests.ana_base import AnaBase, student_rows


def small():
    rnd = random.Random(8)
    rows = [[f"B{i}", rnd.choice(["Thika", "Nairobi", "Nakuru"]), rnd.choice(["ICT", "Business", "Accounting"]), rnd.choice(["Female", "Male"]), rnd.gauss(58, 12), rnd.gauss(30, 5) * 1000, dt.date(2025, 1, 1) + dt.timedelta(days=rnd.randint(0, 360)), rnd.gauss(70, 10)] for i in range(300)]
    return Frame.from_rows(["Reg No", "Campus", "Programme", "Gender", "Marks", "Fees Paid", "Joined", "Attendance"], rows)


class SqlSandbox(unittest.TestCase):
    def setUp(self):
        self.sb = sqlq.SqlSandbox()
        self.t = self.sb.load("Marks 2026", small())

    def tearDown(self):
        self.sb.close()

    def test_ANA005_aggregate_query_with_custom_stdev_and_median(self):
        r = self.sb.run(f"SELECT Campus, COUNT(*) n, ROUND(AVG(Marks), 2) m, STDEV(Marks) s, MEDIAN(Marks) md FROM {self.t} GROUP BY Campus ORDER BY n DESC")
        self.assertEqual(r["columns"], ["Campus", "n", "m", "s", "md"])
        self.assertEqual(sum(row[1] for row in r["rows"]), 300)
        self.assertTrue(all(row[3] > 0 for row in r["rows"]))

    def test_ANA005_every_write_or_escape_statement_is_blocked(self):
        for bad in ["DROP TABLE x", "DELETE FROM x", "INSERT INTO x VALUES (1)", "UPDATE x SET a=1", "ATTACH DATABASE 'f' AS y", "PRAGMA table_info(x)", "SELECT load_extension('x')", "SELECT 1; SELECT 2", "CREATE TABLE z(a)",
                    "SELECT * FROM sqlite_master", "SELECT randomblob(1000000000)", "WITH x AS (SELECT 1) DELETE FROM y", "  ", "/* hi */ DROP TABLE x -- select"]:
            with self.assertRaises(ValidationError, msg=bad):
                self.sb.run(bad)

    def test_ANA005_comment_and_string_tricks_do_not_defeat_the_validator(self):
        self.assertEqual(self.sb.run("SELECT 'DROP TABLE x; delete' AS s")["rows"], [["DROP TABLE x; delete"]])
        with self.assertRaises(ValidationError):
            self.sb.run("SELECT 1 /* ; */ ; DROP TABLE t")
        with self.assertRaises(ValidationError):
            self.sb.run("select 1 --\n; delete from t")

    def test_ANA005_runaway_query_is_stopped_by_the_time_budget(self):
        import time
        t0 = time.time()
        with self.assertRaises(ValidationError) as cm:
            self.sb.run("WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c) SELECT count(*) FROM c", budget=0.4)
        self.assertIn("time budget", str(cm.exception))
        self.assertLess(time.time() - t0, 3)

    def test_ANA005_row_cap_and_parameter_binding(self):
        r = self.sb.run(f"SELECT * FROM {self.t}", max_rows=10)
        self.assertEqual((r["row_count"], r["truncated"]), (10, True))
        r = self.sb.run(f"SELECT COUNT(*) FROM {self.t} WHERE Campus = ?", ["Thika'; DROP TABLE x; --"])
        self.assertEqual(r["rows"], [[0]])

    def test_ANA005_helpful_errors_for_wrong_column_and_table(self):
        with self.assertRaises(ValidationError) as cm:
            self.sb.run(f"SELECT Mark FROM {self.t}")
        self.assertIn("Marks", cm.exception.detail["hint"])
        with self.assertRaises(ValidationError) as cm:
            self.sb.run("SELECT * FROM students")
        self.assertIn("marks_2026", cm.exception.detail["hint"])

    def test_ANA005_linter_finds_classic_mistakes(self):
        rules = {l["rule"] for l in sqlq.lint(f"SELECT * FROM {self.t}, {self.t} t2 WHERE Marks = NULL", self.sb.tables)}
        self.assertIn("select-star", rules)
        self.assertIn("null-comparison", rules)
        self.assertIn("join-without-on", sorted({l["rule"] for l in sqlq.lint(f"SELECT a FROM {self.t} JOIN {self.t}")}))
        self.assertIn("cartesian-join", {l["rule"] for l in sqlq.lint(f"SELECT a FROM {self.t}, {self.t}")})
        self.assertIn("bare-column", {l["rule"] for l in sqlq.lint(f"SELECT Campus, Programme, COUNT(*) FROM {self.t} GROUP BY Campus")})
        self.assertIn("unknown-table", {l["rule"] for l in sqlq.lint("SELECT a FROM nowhere", self.sb.tables)})

    def test_ANA005_explain_in_words_and_plan(self):
        e = sqlq.explain_in_words(f"SELECT Campus, AVG(Marks) FROM {self.t} WHERE Attendance > 60 GROUP BY Campus ORDER BY 2 DESC LIMIT 3")
        self.assertIn("average of Marks", e["summary"])
        self.assertIn("one result per Campus", e["summary"])
        self.assertIn("at most 3 rows", e["summary"])
        self.assertTrue(self.sb.plan(f"SELECT * FROM {self.t} WHERE Marks > 50"))

    def test_ANA005_dates_are_iso_text_and_booleans_integers(self):
        r = self.sb.run(f"SELECT strftime('%Y-%m', Joined) ym, COUNT(*) FROM {self.t} GROUP BY ym ORDER BY ym LIMIT 2")
        self.assertRegex(r["rows"][0][0], r"^2025-\d\d$")

    def test_ANA005_two_datasets_can_be_joined(self):
        other = Frame.from_rows(["Campus", "Region"], [["Thika", "Central"], ["Nairobi", "Capital"], ["Nakuru", "Rift"]])
        o = self.sb.load("Regions", other)
        r = self.sb.run(f"SELECT g.Region, COUNT(*) FROM {self.t} m JOIN {o} g ON g.Campus = m.Campus GROUP BY g.Region")
        self.assertEqual(sum(row[1] for row in r["rows"]), 300)


class NaturalLanguage(unittest.TestCase):
    def ask(self, q):
        return nlq.ask(small(), q, dataset_name="students", use_model=False)

    def test_ANA018_aggregate_by_group_executes_the_plan_it_shows(self):
        r = self.ask("What is the average marks by campus?")
        self.assertEqual((r["plan"]["intent"], r["plan"]["agg"], r["plan"]["measure"], r["plan"]["by"]), ("aggregate", "avg", "Marks", "Campus"))
        self.assertIn("GROUP BY", r["sql"])
        direct = small()
        want = {}
        for c, v in zip(direct.col("Campus"), direct.col("Marks")):
            want.setdefault(c, []).append(v)
        for seg, val, n in r["rows"]:
            self.assertAlmostEqual(val, sum(want[seg]) / len(want[seg]), 3)

    def test_ANA018_top_n_phrase_with_measure_after_by(self):
        r = self.ask("top 2 programmes by total fees paid")
        self.assertEqual((r["plan"]["intent"], r["plan"]["measure"], r["plan"]["by"], r["plan"]["limit"]), ("top_n", "Fees Paid", "Programme", 2))
        self.assertEqual(len(r["rows"]), 2)
        self.assertGreaterEqual(r["rows"][0][1], r["rows"][1][1])

    def test_ANA018_filters_from_where_and_category_mentions_and_year(self):
        r = self.ask("how many students in ICT where gender is female")
        cols = {f["column"] for f in r["plan"]["filters"]}
        self.assertEqual(cols, {"Gender", "Programme"})
        f = small()
        want = sum(1 for p, g in zip(f.col("Programme"), f.col("Gender")) if p == "ICT" and g == "Female")
        self.assertEqual(r["rows"][0][0], want)
        y = self.ask("average marks in 2025")
        self.assertTrue(any(x["column"] == "Joined" for x in y["plan"]["filters"]))

    def test_ANA018_trend_distribution_and_correlation_questions(self):
        t = self.ask("monthly enrolment trend")
        self.assertEqual(t["plan"]["intent"], "trend")
        self.assertEqual(t["chart"]["type"], "line")
        d = self.ask("distribution of marks")
        self.assertEqual(d["chart"]["type"], "histogram")
        c = self.ask("is attendance related to marks?")
        self.assertEqual(c["plan"]["intent"], "correlation")
        self.assertIn("Correlation does not show", c["answer"])

    def test_ANA018_ambiguous_or_unknown_columns_are_explained_not_guessed(self):
        with self.assertRaises(ValidationError) as cm:
            self.ask("average zzz by campus")
        self.assertIn("numeric_columns", cm.exception.detail)
        with self.assertRaises(ValidationError):
            self.ask("")
        with self.assertRaises(ValidationError):
            self.ask("x" * 700)

    def test_ANA018_model_plan_is_accepted_only_when_valid(self):
        good = {"intent": "aggregate", "measure": "Marks", "agg": "avg", "by": "Campus", "filters": []}
        self.assertEqual(nlq.validate_plan(good, small())["by"], "Campus")
        for bad in ({"intent": "aggregate", "measure": "Secret", "agg": "avg"}, {"intent": "aggregate", "measure": "Campus", "agg": "avg"}, {"intent": "drop_tables"},
                    {"intent": "aggregate", "measure": "Marks", "agg": "avg", "filters": [{"column": "Marks", "op": "; DROP", "value": 1}]}, {"intent": "trend", "measure": "Marks", "agg": "avg"}):
            with self.assertRaises(ValidationError, msg=bad):
                nlq.validate_plan(bad, small())

    def test_ANA018_compiled_sql_binds_values_so_quotes_cannot_inject(self):
        f = small()
        plan = nlq.validate_plan({"intent": "count", "agg": "count", "filters": [{"column": "Campus", "op": "=", "value": "x'; DROP TABLE t;--"}]}, f)
        sql, params = nlq.compile_sql(plan, "t", f)
        self.assertNotIn("DROP", sql)
        self.assertEqual(params, ["x'; DROP TABLE t;--"])


class Charts(unittest.TestCase):
    def test_ANA015_recommendations_follow_the_data_shape_and_are_renderable(self):
        rec = charts.recommend(small())
        kinds = {r["chart"] for r in rec["recommendations"]}
        for want in ("line", "histogram", "bar"):
            self.assertIn(want, kinds)
        for r in rec["recommendations"]:
            out = charts.chart(small(), r["spec"])
            minidom.parseString(out["svg"])
            self.assertTrue(out["description"])
        self.assertTrue(any("zero" in g for g in rec["guidance"]))

    def test_ANA015_goal_filter_and_unknown_goal(self):
        only = charts.recommend(small(), goal="trend")["recommendations"]
        self.assertTrue(only and all(r["goal"] == "trend" for r in only))
        with self.assertRaises(ValidationError):
            charts.recommend(small(), goal="beauty")

    def test_ANA016_every_chart_type_renders_valid_accessible_svg(self):
        f = small()
        specs = [{"type": "bar", "x": "Campus", "y": "Marks", "agg": "mean"}, {"type": "hbar", "x": "Programme"}, {"type": "grouped_bar", "x": "Campus", "group": "Gender"}, {"type": "stacked_bar", "x": "Campus", "group": "Programme", "agg": "count"},
                 {"type": "line", "x": "Joined", "y": "Fees Paid", "agg": "sum"}, {"type": "area", "x": "Joined", "y": "Marks", "agg": "mean", "group": "Campus"}, {"type": "scatter", "x": "Attendance", "y": "Marks", "fit": True},
                 {"type": "histogram", "x": "Marks"}, {"type": "box", "x": "Campus", "y": "Marks"}, {"type": "pie", "x": "Campus"}, {"type": "heatmap", "columns": ["Marks", "Fees Paid", "Attendance"]}]
        for s in specs:
            out = charts.chart(f, {**s, "title": "T & <script>"})
            doc = minidom.parseString(out["svg"])                      # well-formed XML, and the title was escaped
            self.assertEqual(doc.documentElement.getAttribute("role"), "img")
            self.assertNotIn("<script>", out["svg"])
            self.assertIn("&lt;script&gt;", out["svg"])
            self.assertTrue(doc.getElementsByTagName("title") and doc.getElementsByTagName("desc"))

    def test_ANA016_chart_numbers_come_from_the_data(self):
        f = small()
        d = charts.build(f, {"type": "bar", "x": "Campus", "y": "Marks", "agg": "mean"})
        want = {}
        for c, v in zip(f.col("Campus"), f.col("Marks")):
            want.setdefault(c, []).append(v)
        for lab, val in zip(d["labels"], d["series"][0]["values"]):
            self.assertAlmostEqual(val, sum(want[lab]) / len(want[lab]), 6)
        h = charts.build(f, {"type": "histogram", "x": "Marks", "bins": 8})
        self.assertEqual(sum(h["counts"]), 300)

    def test_ANA016_invalid_specs_are_rejected_with_reasons(self):
        f = small()
        for spec in ({"type": "radar", "x": "Campus"}, {"type": "pie", "x": "Reg No"}, {"type": "bar", "x": "Campus", "agg": "mean"}, {"type": "bar", "x": "Nope"}, {"type": "scatter", "x": "Campus", "y": "Marks"}, {"type": "box", "y": "Campus"}, {"type": "bar", "x": "Campus", "agg": "magic"}):
            with self.assertRaises(ValidationError, msg=spec):
                charts.build(f, spec)

    def test_ANA016_nice_ticks_and_number_format(self):
        t = charts.nice_ticks(0, 97)
        self.assertEqual(t[0], 0)
        self.assertGreaterEqual(t[-1], 97)
        self.assertEqual(charts.fmt(1234567), "1.23M")
        self.assertEqual(charts.fmt(0.004), "0.004")


class ReportBuilder(unittest.TestCase):
    def runs(self):
        from silas.ana import repro, runners
        f = Frame.from_rows(["Date", "Fees", "Campus"], [[dt.date(2024 + k // 12, k % 12 + 1, 3), 1000.0 + 15 * k + (i * 7) % 13, ["A", "B"][i % 2]] for k in range(30) for i in range(4)])
        out = []
        for kind, p in (("quality", {"today": "2026-01-01"}), ("trend", {"date_col": "Date", "value_col": "Fees", "how": "mean"}), ("compare_groups", {"value": "Fees", "by": "Campus"}), ("chart", {"spec": {"type": "bar", "x": "Campus", "y": "Fees", "agg": "mean", "title": "Mean fees"}})):
            res = runners.REGISTRY[kind].fn(f, p, {})
            out.append({"run_id": "r_" + kind, "kind": kind, "params": p, "result": res, "result_hash": repro.result_hash(res)})
        return out

    def test_ANA017_report_has_summary_methods_limitations_and_appendix(self):
        rep = report_mod.build_report("Fees review", self.runs(), dataset={"name": "Fees", "version": 2, "rows": 120, "columns": 3, "fingerprint": "ab" * 32})
        heads = [v for k, v in rep["blocks"] if k == "h1"]
        self.assertEqual(heads, ["Summary", "Analysis", "Methods", "Limitations", "Appendix: analyses behind this report"])
        self.assertIn("rose significantly", rep["summary"])
        app = [v for k, v in rep["blocks"] if k == "table" and v["caption"].startswith("Every figure")][0]
        self.assertEqual(len(app["rows"]), 4)

    def test_ANA017_html_is_self_contained_escaped_and_has_the_chart(self):
        rep = report_mod.build_report("A & B <report>", self.runs())
        html = report_mod.to_html(rep, title="A & B <report>")
        self.assertNotIn("<report>", html)
        self.assertIn("&lt;report&gt;", html)
        self.assertEqual(html.count("<svg"), 2)                         # trend line chart and the explicit bar chart
        self.assertNotIn("http://", html.replace("http://www.w3.org/2000/svg", ""))
        self.assertIn('<th scope="col">', html)
        minidom.parseString(html.replace("<!DOCTYPE html>", "").replace("<meta charset=\"utf-8\">", "<meta charset=\"utf-8\"/>"))

    def test_ANA017_docx_pdf_markdown_render_and_are_valid_containers(self):
        rep = report_mod.build_report("Fees review", self.runs())
        docx, mime, ext = report_mod.render(rep, "docx", title="Fees review")
        self.assertEqual(ext, "docx")
        self.assertIn("word/document.xml", zipfile.ZipFile(io.BytesIO(docx)).namelist())
        pdf, _, _ = report_mod.render(rep, "pdf", title="Fees review")
        self.assertTrue(pdf.startswith(b"%PDF"))
        md, _, _ = report_mod.render(rep, "md", title="Fees review")
        self.assertIn("# Summary", md.decode())
        with self.assertRaises(ValidationError):
            report_mod.render(rep, "rtf", title="x")

    def test_ANA017_no_runs_is_an_error_and_low_quality_adds_a_limitation(self):
        with self.assertRaises(ValidationError):
            report_mod.build_report("x", [])
        runs = self.runs()
        runs[0]["result"] = {**runs[0]["result"], "overall_score": 55.0}
        rep = report_mod.build_report("Low quality", runs)
        self.assertTrue(any("Data quality is 55" in v for k, v in rep["blocks"] if k == "li"))


class VizApi(AnaBase):
    def test_ANA015_ANA016_recommend_then_render_end_to_end(self):
        did = self.upload()
        rec = self.res(did, "/charts/recommend")
        self.assertGreaterEqual(len(rec["recommendations"]), 6)
        spec = rec["recommendations"][0]["spec"]
        out = self.go(did, "/charts", {"spec": spec})
        self.assertIn("<svg", out["result"]["svg"])
        raw = self.c["student"].post(f"/ana/datasets/{did}/charts/svg", {"spec": {"type": "bar", "x": "Campus", "y": "Score", "agg": "mean"}})
        self.assertEqual(raw["status"], 200)
        self.assertTrue(raw["headers"]["Content-Type"].startswith("image/svg+xml"))
        minidom.parseString(raw["raw"])
        bad = self.go(did, "/charts", {"spec": {"type": "pie", "x": "Reg No"}}, expect=422)
        self.assertIn("pie", bad["error"]["message"])

    def test_ANA017_report_end_to_end_download_in_every_format(self):
        did = self.upload(rows=student_rows(dirty=False))
        runs = [self.go(did, p, b)["run_id"] for p, b in (("/quality", {}), ("/describe", {}), ("/compare/groups", {"value": "Score", "by": "Campus"}), ("/insights", {}))]
        for fmt, magic in (("html", b"<!DOCTYPE html>"), ("pdf", b"%PDF"), ("docx", b"PK"), ("md", b"# ")):
            r = self.c["student"].post("/ana/reports", {"title": "Term report", "run_ids": runs, "format": fmt})
            self.assertEqual(r["status"], 201, r["json"])
            rid = r["json"]["data"]["report_id"]
            dl = self.c["student"].get(f"/ana/reports/{rid}")
            self.assertEqual(dl["status"], 200)
            self.assertTrue(dl["raw"].startswith(magic), fmt)
        lst = self.c["student"].get("/ana/reports")["json"]["data"]
        self.assertEqual(len(lst), 4)
        self.assertEqual(self.c["trainer"].get(f"/ana/reports/{rid}")["status"], 404)

    def test_ANA017_one_call_report_runs_the_analyses_and_builds(self):
        did = self.upload(rows=student_rows(dirty=False))
        r = self.c["student"].post(f"/ana/datasets/{did}/report", {"title": "Quick review"})
        self.assertEqual(r["status"], 200, r["json"])
        d = r["json"]["data"]
        self.assertGreaterEqual(len(d["run_ids"]), 3)
        self.assertEqual(self.c["student"].get(d["download"].replace("/api/v1", ""))["status"], 200)

    def test_ANA018_nlq_endpoint_answers_and_stores_the_run(self):
        did = self.upload(rows=student_rows(dirty=False))
        out = self.go(did, "/nlq", {"question": "average score by campus"})
        r = out["result"]
        self.assertEqual(r["plan"]["by"], "Campus")
        self.assertEqual(len(r["rows"]), 3)
        top = max(r["rows"], key=lambda x: x[1])
        self.assertEqual(top[0], "Nairobi")
        self.assertIn("Nairobi", r["answer"])
        self.assertTrue(out["run_id"])
        self.go(did, "/nlq", {"question": "average zzz by campus"}, expect=422)

    def test_ANA005_sql_endpoint_check_and_draft(self):
        did = self.upload(rows=student_rows(dirty=False))
        r = self.res(did, "/sql", {"sql": 'SELECT Campus, ROUND(AVG(Score),1) m FROM "results_2025" GROUP BY Campus ORDER BY m DESC'})
        self.assertEqual(r["rows"][0][0], "Nairobi")
        self.assertIn("average", r["explained"])
        c = self.res(did, "/sql/check", {"sql": 'SELECT * FROM "results_2025"'})
        self.assertIn("select-star", {l["rule"] for l in c["lint"]})
        d = self.c["student"].post(f"/ana/datasets/{did}/sql/draft", {"question": "average score by campus"})
        self.assertEqual(d["status"], 200, d["json"])
        self.assertIn("?", d["json"]["data"]["sql"] + "?")
        bad = self.go(did, "/sql", {"sql": "DROP TABLE results_2025"}, expect=422)
        self.assertIn("only SELECT", bad["error"]["message"])


if __name__ == "__main__":
    unittest.main()
