"""ANA001-ANA004: the typed frame, CSV / Excel / JSON readers and the dataset API they feed."""
import base64
import datetime as dt
import io
import json
import unittest
import zipfile

from silas.ana import ingest
from silas.ana.frame import Frame, parse_date, parse_datetime, parse_number, normalise_names
from silas.errors import ValidationError
from tests.ana_base import AnaBase, FEES_HEADER, HEADER, monthly_fees_rows, student_rows, to_csv
from tests.test_api import multipart


class FrameTypes(unittest.TestCase):
    def test_ANA002_number_formats_college_staff_actually_use(self):
        cases = {"KES 45,000": (45000.0, "currency"), "(1,200)": (-1200.0, "currency" if False else None), "12%": (12.0, "percent"), "1.2e3": (1200.0, None), "-7": (-7.0, None), "Ksh. 3,500.50": (3500.5, "currency"), "1,2": (None, None), "abc": (None, None), "": (None, None)}
        for text, (v, u) in cases.items():
            got = parse_number(text)
            self.assertEqual(got[0], v, text)
        self.assertEqual(parse_number("KES 45,000")[1], "currency")
        self.assertEqual(parse_number("12%")[1], "percent")

    def test_ANA002_dates_are_day_first_and_ambiguity_is_reported(self):
        self.assertEqual(parse_date("03/04/2026"), (dt.date(2026, 4, 3), True))
        self.assertEqual(parse_date("15/03/2026"), (dt.date(2026, 3, 15), False))
        self.assertEqual(parse_date("03/15/2026"), (dt.date(2026, 3, 15), False))
        self.assertEqual(parse_date("15 Mar 2026")[0], dt.date(2026, 3, 15))
        self.assertEqual(parse_date("March 5, 2026")[0], dt.date(2026, 3, 5))
        self.assertEqual(parse_date("2026-02-30"), (None, False))
        self.assertEqual(parse_datetime("2026-03-15 14:30")[0], dt.datetime(2026, 3, 15, 14, 30))
        self.assertEqual(parse_datetime("15/03/2026 2:05 PM")[0], dt.datetime(2026, 3, 15, 14, 5))

    def test_ANA002_type_inference_and_missing_tokens(self):
        f = Frame.from_rows(["Reg No", "Fee", "Paid %", "Joined", "Active", "Grade", "Note"],
                            [["B1", "KES 45,000", "12%", "03/04/2026", "yes", "A", "n/a"], ["B2", "(1,200)", "15%", "15 Mar 2026", "no", "B", "-"], ["B3", "n/a", "20%", "2026-03-01", "yes", "A", ""],
                             ["B4", "KES 9,000", "11%", "2026-03-02", "no", "A", None], ["B5", "KES 8,000", "13%", "2026-03-03", "yes", "B", ""], ["B6", "KES 7,000", "14%", "2026-03-04", "no", "A", ""]])
        self.assertEqual(f.dtypes[:6], ["id", "int", "float", "date", "bool", "category"])
        self.assertEqual(f.col("Fee")[:3], [45000, -1200, None])
        self.assertEqual(f.col("Note"), [None] * 6)
        self.assertTrue(any("ambiguous" in n for n in f.notes))
        self.assertEqual(f.units["Fee"], "currency")

    def test_ANA002_identifier_with_leading_zeros_stays_text(self):
        f = Frame.from_rows(["Admission No", "x"], [["00123", 1], ["00456", 2], ["00789", 3]])
        self.assertEqual(f.col("Admission No"), ["00123", "00456", "00789"])

    def test_ANA002_duplicate_and_blank_headers_are_renamed(self):
        self.assertEqual(normalise_names(["A", "a", "", None, "B"]), ["A", "a_2", "column_3", "column_4", "B"])

    def test_ANA002_fingerprint_is_deterministic_and_content_sensitive(self):
        a = Frame.from_rows(["x", "y"], [[1, "a"], [2, "b"]])
        b = Frame.from_rows(["x", "y"], [[1, "a"], [2, "b"]])
        c = Frame.from_rows(["x", "y"], [[1, "a"], [2, "c"]])
        self.assertEqual(a.fingerprint(), b.fingerprint())
        self.assertNotEqual(a.fingerprint(), c.fingerprint())
        self.assertEqual(Frame.loads(a.dumps()).fingerprint(), a.fingerprint())

    def test_ANA002_frame_rejects_ragged_columns_and_unknown_names(self):
        with self.assertRaises(ValidationError):
            Frame(["a", "b"], [[1, 2], [1]])
        f = Frame.from_rows(["a"], [[1], [2]])
        with self.assertRaises(ValidationError) as cm:
            f.col("zzz")
        self.assertIn("unknown column", str(cm.exception))
        self.assertEqual(f.col("A"), [1, 2])             # case-insensitive lookup

    def test_ANA026_sort_puts_missing_last_in_both_directions(self):
        f = Frame.from_rows(["x"], [[3], [None], [1], [2]])
        self.assertEqual(f.sort([("x", False)]).col("x"), [1, 2, 3, None])
        self.assertEqual(f.sort([("x", True)]).col("x"), [3, 2, 1, None])


class CsvReader(unittest.TestCase):
    def test_ANA002_delimiter_detection_comma_semicolon_tab_pipe(self):
        for d in (",", ";", "\t", "|"):
            data = to_csv(["a", "b", "c"], [[1, 2, 3], [4, 5, 6], [7, 8, 9]], d)
            fr, rep = ingest.read_csv(data)
            self.assertEqual(fr.ncols, 3, d)
            self.assertEqual(rep["delimiter_detected"], True)

    def test_ANA002_title_rows_summary_rows_and_decimal_comma(self):
        text = "MAU Business College\nTerm report\n\nReg No;Name;Score\nB1;Ann;45,5\nB2;Bob;60\nB3;Cy;70,25\nTotal;;175\n"
        fr, rep = ingest.read_csv(text.encode())
        self.assertEqual(fr.names, ["Reg No", "Name", "Score"])
        self.assertEqual(fr.col("Score"), [45.5, 60.0, 70.25])
        self.assertEqual(rep["skipped_title_rows"], 3)
        self.assertEqual(rep["summary_rows_removed"][0]["label"], "Total")
        self.assertTrue(any("decimal comma" in w for w in rep["warnings"]))

    def test_ANA002_encodings_bom_utf16_and_cp1252(self):
        base = "name,score\nZuri,10\nJosé,20\n"
        fr, rep = ingest.read_csv(b"\xef\xbb\xbf" + base.encode("utf-8"))
        self.assertEqual((rep["encoding"], fr.names[0]), ("utf-8-sig", "name"))
        fr, rep = ingest.read_csv(base.encode("utf-16"))
        self.assertEqual(rep["encoding"], "utf-16")
        fr, rep = ingest.read_csv(base.encode("cp1252"))
        self.assertEqual(rep["encoding"], "cp1252")
        self.assertIn("José", fr.col("name"))
        self.assertTrue(any("Windows-1252" in w for w in rep["warnings"]))

    def test_ANA002_ragged_rows_are_padded_and_reported(self):
        fr, rep = ingest.read_csv(b"a,b,c\n1,2,3\n4,5\n6,7,8,9\n")
        self.assertEqual(fr.nrows, 3)
        self.assertEqual(rep["ragged_rows"], 2)
        self.assertEqual(fr.col("c"), [3, None, 8])

    def test_ANA002_binary_and_empty_input_are_refused(self):
        with self.assertRaises(ValidationError):
            ingest.read_csv(b"\x00\x01\x02binary\x00")
        with self.assertRaises(ValidationError):
            ingest.read_csv(b"\n\n\n")

    def test_ANA002_header_options(self):
        fr, _ = ingest.read_csv(b"1,2\n3,4\n5,6\n", header=False)
        self.assertEqual(fr.names, ["column_1", "column_2"])
        self.assertEqual(fr.nrows, 3)


class ExcelReader(unittest.TestCase):
    def workbook(self):
        import openpyxl
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Marks"
        ws.append(["Student", "Score", "Date"])
        for i in range(2, 12):
            ws.append([f"S{i}", 40 + i, dt.date(2026, 3, 1) + dt.timedelta(days=i)])
        ws["D2"], ws["D3"] = "=B2*2", "=B3*2"
        ws.append(["Total", "=SUM(B2:B11)", None])
        h = wb.create_sheet("Hidden")
        h.append(["x"]); h.append([1])
        h.sheet_state = "hidden"
        bio = io.BytesIO()
        wb.save(bio)
        return bio.getvalue()

    def test_ANA003_reads_values_dates_formulas_and_skips_hidden_sheet(self):
        try:
            data = self.workbook()
        except ImportError:
            self.skipTest("openpyxl is only needed to build the fixture")
        fr, rep = ingest.read_excel(data)
        self.assertEqual(rep["sheet"], "Marks")
        self.assertEqual(fr.names[:3], ["Student", "Score", "Date"])
        self.assertEqual(fr.dtypes[2], "date")
        self.assertEqual(fr.col("Date")[0], dt.date(2026, 3, 3))
        self.assertEqual(rep["formula_cells"], 3)
        self.assertEqual([s["hidden"] for s in rep["sheets"]], [False, True])
        self.assertEqual(rep["summary_rows_removed"][0]["label"], "Total")

    def test_ANA003_named_sheet_and_unknown_sheet(self):
        try:
            data = self.workbook()
        except ImportError:
            self.skipTest("openpyxl")
        fr, rep = ingest.read_excel(data, sheet="Hidden")
        self.assertEqual(fr.names, ["x"])
        with self.assertRaises(ValidationError) as cm:
            ingest.read_excel(data, sheet="Nope")
        self.assertIn("Marks", json.dumps(cm.exception.detail))

    def test_ANA003_legacy_xls_corrupt_zip_and_non_workbook_are_refused(self):
        with self.assertRaises(ValidationError) as cm:
            ingest.read_workbook(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"0" * 100)
        self.assertIn("xls", str(cm.exception))
        with self.assertRaises(ValidationError):
            ingest.read_workbook(b"PK\x03\x04garbage")
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("hello.txt", "hi")
        with self.assertRaises(ValidationError):
            ingest.read_workbook(buf.getvalue())

    def test_ANA003_column_reference_helpers(self):
        self.assertEqual([ingest.index_to_col(i) for i in (0, 25, 26, 51, 701, 702)], ["A", "Z", "AA", "AZ", "ZZ", "AAA"])
        self.assertEqual([ingest.col_to_index(c) for c in ("A", "Z", "AA", "AZ", "ZZ", "AAA")], [0, 25, 26, 51, 701, 702])
        self.assertEqual(ingest.split_ref("$B$12"), (11, 1))

    def test_ANA003_workbook_without_cell_types_and_error_cells(self):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("xl/workbook.xml", '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>')
            z.writestr("xl/_rels/workbook.xml.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml" Type="x"/></Relationships>')
            z.writestr("xl/worksheets/sheet1.xml", '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>name</t></is></c><c r="B1" t="inlineStr"><is><t>v</t></is></c></row>'
                                                  '<row r="2"><c r="A2" t="inlineStr"><is><t>a</t></is></c><c r="B2"><v>5</v></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>b</t></is></c><c r="B3" t="e"><v>#DIV/0!</v></c></row></sheetData></worksheet>')
        fr, rep = ingest.read_excel(buf.getvalue())
        self.assertEqual(fr.col("v"), [5, None])
        self.assertEqual(rep["error_cells"], 1)
        self.assertTrue(any("#DIV/0!" in w for w in rep["warnings"]))


class JsonReader(unittest.TestCase):
    def test_ANA004_finds_records_under_a_wrapper_key_and_flattens_nested_objects(self):
        doc = {"meta": {"v": 1}, "data": [{"id": 1, "student": {"name": "Ann", "campus": "Thika"}, "scores": [10, 20]}, {"id": 2, "student": {"name": "Bob", "campus": "Nairobi"}, "scores": [30]}]}
        fr, rep = ingest.read_json(json.dumps(doc).encode())
        self.assertEqual(rep["records_path"], "$.data")
        self.assertEqual(fr.names, ["id", "student.name", "student.campus", "scores"])
        self.assertEqual(fr.col("scores"), ["10|20", "30"])

    def test_ANA004_json_lines_and_array_of_arrays_and_object_of_objects(self):
        fr, rep = ingest.read_json(b'{"a":1,"b":"x"}\n{"a":2,"b":"y"}\n')
        self.assertEqual((rep["format"], fr.nrows), ("jsonl", 2))
        fr, rep = ingest.read_json(b'[["name","score"],["Ann",10],["Bob",20]]')
        self.assertEqual(fr.names, ["name", "score"])
        fr, rep = ingest.read_json(json.dumps({"S1": {"score": 1}, "S2": {"score": 2}}).encode())
        self.assertEqual(fr.names, ["_key", "score"])

    def test_ANA004_explode_nested_array_to_rows(self):
        doc = [{"student": "Ann", "units": [{"code": "A", "mark": 50}, {"code": "B", "mark": 60}]}, {"student": "Bob", "units": [{"code": "A", "mark": 70}]}]
        fr, rep = ingest.read_json(json.dumps(doc).encode(), explode="units")
        self.assertEqual(fr.nrows, 3)
        self.assertEqual(fr.col("units.mark"), [50, 60, 70])
        self.assertTrue(any("expanded" in w for w in rep["warnings"]))

    def test_ANA004_missing_keys_are_gaps_and_depth_bomb_is_refused(self):
        fr, rep = ingest.read_json(b'[{"a":1,"b":2},{"a":3}]')
        self.assertEqual(fr.col("b"), [2, None])
        self.assertEqual(rep["ragged_keys"], 1)
        deep = "[" * 40 + "1" + "]" * 40
        with self.assertRaises(ValidationError):
            ingest.read_json(deep.encode())
        with self.assertRaises(ValidationError):
            ingest.read_json(b"not json at all {")
        with self.assertRaises(ValidationError):
            ingest.read_json(b"42")

    def test_ANA004_explicit_path_and_bad_path(self):
        doc = {"a": {"b": [{"x": 1}, {"x": 2}]}}
        fr, rep = ingest.read_json(json.dumps(doc).encode(), path="a.b")
        self.assertEqual(fr.col("x"), [1, 2])
        with self.assertRaises(ValidationError):
            ingest.read_json(json.dumps(doc).encode(), path="a.zzz")


class DatasetApi(AnaBase):
    def test_ANA002_csv_upload_json_body_and_multipart_give_the_same_dataset(self):
        data = to_csv(HEADER, student_rows(40))
        r1 = self.c["student"].post("/ana/datasets", {"filename": "r.csv", "content_base64": base64.b64encode(data).decode(), "name": "Dataset A"})
        body, ct = multipart({"name": "Dataset B"}, "file", "r.csv", data)
        r2 = self.c["student"].call("POST", "/ana/datasets", raw=body, ctype=ct)
        self.assertEqual((r1["status"], r2["status"]), (201, 201))
        a, b = r1["json"]["data"], r2["json"]["data"]
        self.assertEqual(a["dataset"]["rows"], b["dataset"]["rows"])
        self.assertEqual(a["read_report"]["delimiter"], ",")
        types = {c["name"]: c["dtype"] for c in a["columns"]}
        self.assertEqual((types["Reg No"], types["Score"], types["Joined"], types["Campus"]), ("id", "float", "date", "category"))

    def test_ANA003_xlsx_upload_through_the_api(self):
        try:
            import openpyxl
        except ImportError:
            self.skipTest("openpyxl")
        wb = openpyxl.Workbook(); ws = wb.active; ws.title = "Fees"
        ws.append(["Student", "Billed", "Paid"])
        for i in range(12):
            ws.append([f"S{i}", 45000, 40000 + i * 100])
        bio = io.BytesIO(); wb.save(bio)
        body, ct = multipart({"name": "Fees workbook", "sheet": "Fees"}, "file", "fees.xlsx", bio.getvalue())
        r = self.c["trainer"].call("POST", "/ana/datasets", raw=body, ctype=ct)
        self.assertEqual(r["status"], 201, r["json"])
        d = r["json"]["data"]
        self.assertEqual((d["read_report"]["format"], d["read_report"]["sheet"], d["dataset"]["rows"]), ("xlsx", "Fees", 12))

    def test_ANA004_json_upload_with_explode_option(self):
        doc = [{"s": "A", "u": [{"m": 1}, {"m": 2}]}, {"s": "B", "u": [{"m": 3}]}]
        r = self.c["student"].post("/ana/datasets", {"filename": "r.json", "text": json.dumps(doc), "name": "Json data", "explode": "u"})
        self.assertEqual(r["status"], 201, r["json"])
        self.assertEqual(r["json"]["data"]["dataset"]["rows"], 3)

    def test_ANA001_dataset_lifecycle_preview_versions_export_rename_delete(self):
        did = self.upload()
        pv = self.c["student"].get(f"/ana/datasets/{did}/preview", query="limit=5&offset=2")["json"]["data"]
        self.assertEqual((len(pv["rows"]), pv["offset"]), (5, 2))
        meta = self.c["student"].get(f"/ana/datasets/{did}")["json"]["data"]
        self.assertEqual((meta["current_version"], meta["role"]), (1, "owner"))
        self.assertTrue(meta["fingerprint"])
        exp = self.c["student"].get(f"/ana/datasets/{did}/export.csv")
        self.assertEqual(exp["status"], 200)
        self.assertTrue(exp["raw"].decode().startswith("Reg No,Student Name"))
        up = self.c["student"].call("PATCH", f"/ana/datasets/{did}", {"name": "Renamed", "tags": ["term1"]})
        self.assertEqual(up["json"]["data"]["name"], "Renamed")
        self.assertEqual(self.c["student"].delete(f"/ana/datasets/{did}")["status"], 200)
        self.assertEqual(self.c["student"].get(f"/ana/datasets/{did}")["status"], 404)

    def test_ANA001_duplicate_name_is_refused_but_other_users_may_reuse_it(self):
        self.upload(name="Same")
        r = self.c["student"].post("/ana/datasets", {"filename": "x.csv", "text": "a,b\n1,2\n", "name": "Same"})
        self.assertEqual(r["status"], 409)
        self.assertEqual(self.c["trainer"].post("/ana/datasets", {"filename": "x.csv", "text": "a,b\n1,2\n", "name": "Same"})["status"], 201)

    def test_ANA002_bad_uploads_are_clean_400s(self):
        c = self.c["student"]
        self.assertEqual(c.post("/ana/datasets", {"filename": "x.csv"})["status"], 422)
        self.assertEqual(c.post("/ana/datasets", {"filename": "x.csv", "content_base64": "!!notbase64!!"})["status"], 422)
        self.assertEqual(c.post("/ana/datasets", {"filename": "x.csv", "text": ""})["status"], 422)
        self.assertEqual(c.post("/ana/datasets", {"filename": "x.csv", "text": "a,b\n1,2\n", "name": "x"})["status"], 422)       # name too short
        self.assertEqual(c.post("/ana/datasets", {"filename": "x.csv", "text": "a,b\n1,2\n", "name": "ok name", "classification": "secret"})["status"], 422)
        self.assertEqual(c.post("/ana/datasets", {"filename": "x.csv", "text": "a,b\n1,2\n", "name": "ok name", "delimiter": "ab"})["status"], 422)

    def test_ANA004_records_endpoint_builds_a_dataset_from_json(self):
        r = self.c["staff"].post("/ana/datasets/records", {"name": "Quick data", "records": [{"campus": "Thika", "n": 5}, {"campus": "Nairobi", "n": 7}]})
        self.assertEqual(r["status"], 201, r["json"])
        r = self.c["staff"].post("/ana/datasets/records", {"name": "Quick rows", "header": ["a", "b"], "rows": [[1, 2], [3, 4]]})
        self.assertEqual(r["json"]["data"]["dataset"]["rows"], 2)
        self.assertEqual(self.c["staff"].post("/ana/datasets/records", {"name": "Empty", "records": []})["status"], 422)

    def test_ANA001_kinds_catalogue_lists_every_analysis_with_its_feature(self):
        kinds = self.c["student"].get("/ana/kinds")["json"]["data"]
        feats = {k["feature"] for k in kinds}
        self.assertEqual(feats, {f"ANA{n:03d}" for n in range(1, 31)} - {"ANA002", "ANA003", "ANA004", "ANA016", "ANA017", "ANA025", "ANA030"} | {"ANA016"})
        self.assertGreaterEqual(len(kinds), 45)

    def test_ANA001_general_analysis_runs_a_plan_and_summarises(self):
        did = self.upload()
        out = self.go(did, "/analyse", {"goal": None})
        res = out["result"]
        self.assertGreaterEqual(res["steps_ok"], 7)
        names = [s["name"] for s in res["plan"]]
        for expected in ("describe", "quality", "missing", "outliers", "correlation", "patterns", "insights", "charts"):
            self.assertIn(expected, names)
        self.assertIn("Quality score", res["headline"])
        self.assertTrue(out["run_id"] and out["result_hash"])
        plan = self.c["student"].get(f"/ana/datasets/{did}/plan")["json"]["data"]
        self.assertEqual([s["name"] for s in plan["steps"]], names)

    def test_ANA001_large_run_can_be_queued_as_a_job(self):
        did = self.upload()
        r = self.c["student"].post(f"/ana/datasets/{did}/jobs", {"kind": "describe", "params": {}})
        self.assertEqual(r["status"], 202, r["json"])
        jid = r["json"]["data"]["job_id"]
        self.app.jobs.run_pending() if hasattr(self.app.jobs, "run_pending") else None
        st = self.c["student"].get(f"/ana/jobs/{jid}")
        self.assertEqual(st["status"], 200)
        self.assertEqual(self.c["trainer"].get(f"/ana/jobs/{jid}")["status"], 404)


if __name__ == "__main__":
    unittest.main()
