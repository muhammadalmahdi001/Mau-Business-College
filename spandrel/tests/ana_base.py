"""Shared fixture for the ANA tests: users in several roles, realistic college datasets (CSV, XLSX, JSON) and helpers.

The datasets are generated deterministically with known structure (a campus effect on marks, an attendance-marks relationship, a rising fee trend with a December peak, planted duplicates,
outliers and missing values) so tests can assert that the analyses *find what was planted* - not just that they run.
"""
from __future__ import annotations

import datetime as dt
import io
import json
import random

from tests.doc_base import DocBase

CAMPUSES = ["Thika", "Nairobi", "Nakuru"]
PROGRAMMES = ["Business", "ICT", "Accounting", "Marketing"]
UNITS = ["MATH101", "ACC102", "ICT103", "MKT104"]
TERMS = ["2025-T1", "2025-T2", "2025-T3"]


def student_rows(n: int = 240, seed: int = 11, dirty: bool = True) -> list[list]:
    """One row per student x unit x term. Planted: Nairobi +7 marks, attendance slope 0.6, MATH101 harder, 3 impossible scores, 15 missing attendance."""
    rnd = random.Random(seed)
    rows = []
    for s in range(n // 4):
        campus = CAMPUSES[s % 3]
        prog = PROGRAMMES[s % 4]
        gender = "Female" if s % 2 else "Male"
        ability = rnd.gauss(55, 9)
        joined = dt.date(2025, 1, 6) + dt.timedelta(days=(s * 5) % 300)
        for t_i, term in enumerate(TERMS[:1 + (s % 3)]):
            for unit in UNITS:
                att = min(100.0, max(30.0, rnd.gauss(72, 14)))
                score = ability + 0.6 * (att - 72) + (7 if campus == "Nairobi" else 0) + (-9 if unit == "MATH101" else 0) + rnd.gauss(0, 6)
                billed = 45000.0 if prog != "ICT" else 52000.0
                paid = billed * min(1.0, max(0.0, rnd.gauss(0.85, 0.2)))
                rows.append([f"B13/{s:05d}/25", f"Student {s}", campus, prog, gender, term, unit, round(max(0.0, min(100.0, score)), 1), round(att, 1), billed, round(paid, 0), joined.strftime("%d/%m/%Y")])
    if not dirty:
        return rows
    for i in (3, 40, 77):
        if i < len(rows):
            rows[i][7] = 450.0                           # impossible mark
    for i in range(5, 5 + 15 * 7, 7):
        if i < len(rows):
            rows[i][8] = None                            # missing attendance
    return rows


HEADER = ["Reg No", "Student Name", "Campus", "Programme", "Gender", "Term", "Unit", "Score", "Attendance", "Fees Billed", "Fees Paid", "Joined"]


def to_csv(header, rows, delimiter=",") -> bytes:
    import csv
    buf = io.StringIO()
    w = csv.writer(buf, delimiter=delimiter, lineterminator="\n")
    w.writerow(header)
    for r in rows:
        w.writerow(["" if v is None else v for v in r])
    return buf.getvalue().encode("utf-8")


def monthly_fees_rows(months: int = 36, seed: int = 5) -> list[list]:
    """Fee receipts: upward trend (+KES 20k/month), December peak, 12 receipts a month, three campuses."""
    rnd = random.Random(seed)
    out = []
    for m in range(months):
        y, mo = 2023 + m // 12, m % 12 + 1
        for k in range(12):
            camp = CAMPUSES[k % 3]
            amt = 80000 + 20000 * m / 12 + (30000 if mo == 12 else 0) + rnd.gauss(0, 4000) + (6000 if camp == "Nairobi" else 0)
            out.append([f"RCP{m:03d}{k:02d}", dt.date(y, mo, min(28, 3 + k * 2)).isoformat(), camp, round(amt, 0)])
    return out


FEES_HEADER = ["Receipt", "Date", "Campus", "Amount"]


class AnaBase(DocBase):
    def setUp(self):
        super().setUp()
        self.ana = self.app.ana

    # ---- uploads
    def upload(self, who="student", name="Results 2025", rows=None, header=None, filename="results.csv", extra=None):
        rows = rows if rows is not None else student_rows()
        header = header or HEADER
        body = {"filename": filename, "text": to_csv(header, rows).decode("utf-8"), "name": name, **(extra or {})}
        r = self.c[who].post("/ana/datasets", body)
        self.assertEqual(r["status"], 201, r["json"])
        return r["json"]["data"]["dataset"]["id"]

    def upload_fees(self, who="student", name="Fee receipts"):
        return self.upload(who, name, monthly_fees_rows(), FEES_HEADER, "fees.csv")

    def go(self, did, path, body=None, who="student", expect=200):
        r = self.c[who].post(f"/ana/datasets/{did}{path}", body or {})
        self.assertEqual(r["status"], expect, r["json"])
        return r["json"]["data"] if expect < 300 else r["json"]

    def res(self, did, path, body=None, who="student"):
        return self.go(did, path, body, who)["result"]

    def error(self, r):
        return (r["json"] or {}).get("error", {})
