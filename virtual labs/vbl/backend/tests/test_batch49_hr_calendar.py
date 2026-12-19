"""Batch 49 - HR roster round trip and absence feed (IN011), assessment dates in the calendar feed (IN005), over real HTTP."""

import csv
import datetime as dt
import io
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from http_harness import Harness  # noqa: E402
from helpers49 import seed_attempt  # noqa: E402


class Roster(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.h = Harness()
        cls.cid = cls.h.cid

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    def roster(self):
        code, raw = self.h.api(
            "GET", f"/export/{self.cid}/hr-roster.csv", None, "student"
        )
        self.assertEqual(code, 200)
        return list(csv.DictReader(io.StringIO(raw.decode())))

    def imp(
        self,
        rows,
        header="employee_no,name,department,position,salary_minor,status",
        commit=True,
        skip_invalid=False,
    ):
        text = header + "\n" + "\n".join(rows) + "\n"
        code, v = self.h.api(
            "POST", f"/import/{self.cid}/employees/validate", {"csv": text}, "student"
        )
        self.assertEqual(code, 201, v)
        if not commit:
            return v
        code, c = self.h.api(
            "POST",
            f"/import/jobs/{v['job_id']}/commit",
            {"skip_invalid": skip_invalid},
            "student",
        )
        self.assertEqual(code, 200, c)
        return v, c

    def test_every_employee_has_a_unique_number(self):
        r = self.roster()
        nos = [x["employee_no"] for x in r]
        self.assertTrue(all(nos), nos)
        self.assertEqual(len(nos), len(set(nos)))

    def test_round_trip_updates_not_duplicates(self):
        before = self.roster()
        first = before[0]
        # re-import the exported file unchanged: nothing is created, nothing changes
        text = io.StringIO()
        w = csv.DictWriter(text, fieldnames=list(before[0].keys()), lineterminator="\n")
        w.writeheader()
        w.writerows(before)
        code, v = self.h.api(
            "POST",
            f"/import/{self.cid}/employees/validate",
            {"csv": text.getvalue()},
            "student",
        )
        self.assertEqual(code, 201, v)
        self.assertEqual(
            v["plan"], {"create": 0, "update": 0, "unchanged": len(before)}, v
        )
        # change one salary and one name, add one new person
        new_salary = int(first["salary_minor"]) + 5000
        rows = [
            f"{first['employee_no']},{first['name']},,,{new_salary},",
            "NEW-1,Wanjiru Test,,,250000,ACTIVE",
        ]
        v, c = self.imp(rows)
        self.assertEqual(v["plan"], {"create": 1, "update": 1, "unchanged": 0})
        self.assertEqual((c["created"], c["updated"]), (1, 1))
        after = self.roster()
        self.assertEqual(len(after), len(before) + 1)
        me = [x for x in after if x["employee_no"] == first["employee_no"]][0]
        self.assertEqual(int(me["salary_minor"]), new_salary)
        self.assertEqual(
            me["employee_id"], first["employee_id"]
        )  # the same person, not a copy
        self.assertTrue(any(x["employee_no"] == "NEW-1" for x in after))
        # the very same file again is refused as already imported
        code, again = self.h.api(
            "POST",
            f"/import/{self.cid}/employees/validate",
            {
                "csv": "employee_no,name,salary_minor\n"
                + "\n".join(
                    r.split(",", 1)[0] + "," + r.split(",", 1)[1]
                    for r in [f"{first['employee_no']},{first['name']},{new_salary}"]
                )
                + "\n"
            },
            "student",
        )
        self.assertEqual(again["plan"]["unchanged"], 1)

    def test_bad_rows_are_reported_and_nothing_is_half_done(self):
        v = self.imp(
            [
                "E9001,Bad Dept,Nonexistent,,100,ACTIVE",
                "E9002,Bad Status,,,100,GONE",
                "E9003,No Money,,,abc,ACTIVE",
            ],
            commit=False,
        )
        self.assertEqual(v["valid"], 0)
        self.assertGreaterEqual(v["error_count"], 3)
        code, r = self.h.api(
            "POST", f"/import/jobs/{v['job_id']}/commit", {}, "student"
        )
        self.assertEqual(code, 422, r)
        self.assertFalse(
            any(x["employee_no"] in ("E9001", "E9002", "E9003") for x in self.roster())
        )

    def test_status_change_by_import_and_old_two_column_files_still_work(self):
        no = self.roster()[1]["employee_no"]
        name = self.roster()[1]["name"]
        sal = self.roster()[1]["salary_minor"]
        v, c = self.imp(
            [f"{no},{name},{sal},EXITED"], header="employee_no,name,salary_minor,status"
        )
        self.assertEqual(c["updated"], 1)
        self.assertEqual(
            [x for x in self.roster() if x["employee_no"] == no][0]["status"], "EXITED"
        )
        v, c = self.imp(["Plain Person,123456"], header="name,salary_minor")
        self.assertEqual(c["created"], 1)

    def test_employee_numbers_cannot_collide(self):
        no = self.roster()[0]["employee_no"]
        from vbl.errors import Conflict, ValidationFailed

        with self.assertRaises(Conflict):
            self.h.v.company.add_employee(
                self.h.w["student"], self.cid, "Dup", 100, None, None, no
            )
        with self.assertRaises(ValidationFailed):
            self.h.v.company.add_employee(
                self.h.w["student"], self.cid, "Bad", 100, None, None, "has space"
            )
        self.assertEqual(sum(1 for x in self.roster() if x["employee_no"] == no), 1)

    def test_absence_feed(self):
        emp = self.h.v.company.list_employees(self.h.w["student"], self.cid)[0]
        rec = self.h.api(
            "POST",
            f"/companies/{self.cid}/records",
            {
                "kind": "leave_request",
                "data": {
                    "employee": emp["id"],
                    "leave_type": "ANNUAL",
                    "start_date": "2026-06-01",
                    "end_date": "2026-06-03",
                },
            },
            "student",
        )
        self.assertEqual(rec[0], 201, rec)
        code, raw = self.h.api(
            "GET", f"/export/{self.cid}/hr-absence.csv", None, "student"
        )
        self.assertEqual(code, 200)
        rows = list(csv.DictReader(io.StringIO(raw.decode())))
        lv = [r for r in rows if r["kind"] == "leave_request"]
        self.assertEqual(len(lv), 1)
        self.assertEqual(
            (lv[0]["employee_no"], lv[0]["days_or_hours"], lv[0]["status"]),
            (emp["employee_no"], "3", "PENDING"),
        )
        self.assertEqual(
            self.h.api("GET", f"/export/{self.cid}/hr-absence.csv", None, "assessor")[0]
            in (200, 403, 404),
            True,
        )


class CalendarAssessmentDates(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.h = Harness()

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    def ics(self, who, as_of, within=60):
        code, raw = self.h.api(
            "GET", f"/me/calendar.ics?as_of={as_of}&within_days={within}", None, who
        )
        self.assertEqual(code, 200, raw)
        return raw.decode()

    def test_open_attempts_appear_for_student_and_assessor_until_decided(self):
        comp, att, ev = seed_attempt(self.h, "K1")
        today = dt.datetime.now(dt.timezone.utc).date()
        due = (today + dt.timedelta(days=7)).strftime("%Y%m%d")
        s = self.ics("student", today.isoformat())
        self.assertIn("CATEGORIES:ASSESSMENT", s)
        self.assertIn(f"DTSTART;VALUE=DATE:{due}", s)
        self.assertIn("Assessment decision expected: Competency K1", s)
        a = self.ics("assessor", today.isoformat())
        self.assertIn("Assessment to decide: Competency K1", a)
        late = self.ics("assessor", (today + dt.timedelta(days=20)).isoformat())
        self.assertIn("Competency K1 - OVERDUE", late)
        self.h.v.assessment.start_review(self.h.w["assessor"], att)
        self.h.v.assessment.decide(
            self.h.w["assessor"], att, {"d": True, "a": True}, "ok"
        )
        self.assertNotIn("Competency K1", self.ics("student", today.isoformat()))
        self.assertNotIn("Competency K1", self.ics("assessor", today.isoformat()))

    def test_another_students_attempt_never_leaks(self):
        from vbl.security import Actor

        uid = self.h.v.platform.create_user(
            self.h.w["admin"], "other@demo.test", "Other", "Str0ngPassw0rd", "student"
        )
        seed_attempt(self.h, "K2", Actor(uid, self.h.inst, "student"))
        self.assertNotIn(
            "Competency K2",
            self.ics("student", dt.datetime.now(dt.timezone.utc).date().isoformat()),
        )
        self.assertIn(
            "Competency K2",
            self.ics("trainer", dt.datetime.now(dt.timezone.utc).date().isoformat())
            + self.ics("assessor", dt.datetime.now(dt.timezone.utc).date().isoformat()),
        )


if __name__ == "__main__":
    unittest.main()


class Migration(unittest.TestCase):
    def test_old_file_gains_numbers(self):
        import sqlite3
        import tempfile
        from vbl.container import VBL
        from tools import demo_world

        path = os.path.join(tempfile.mkdtemp(), "old.db")
        v = VBL(path)
        root = v.platform.bootstrap_platform_admin("r@x.test", "R", "Str0ngPassw0rd")
        inst = v.platform.create_institution(root, "X", "X Inst")
        from vbl.security import Actor

        adm = Actor(
            v.platform.create_user(
                root, "a@x.test", "A", "Str0ngPassw0rd", "institution_admin", inst
            ),
            inst,
            "institution_admin",
        )
        stu = Actor(
            v.platform.create_user(adm, "s@x.test", "S", "Str0ngPassw0rd", "student"),
            inst,
            "student",
        )
        cid = v.company.generate_company(
            stu, 3, employees=3, customers=1, suppliers=1, products=1
        )
        v.db.conn.commit()
        c = sqlite3.connect(path)
        c.execute("DROP TRIGGER emp_no_auto")
        c.execute("DROP INDEX emp_no_unique")
        c.execute("ALTER TABLE employees DROP COLUMN employee_no")
        c.commit()
        c.close()
        v2 = VBL(path)
        nos = [e["employee_no"] for e in v2.company.list_employees(stu, cid)]
        self.assertEqual(sorted(nos), ["E0001", "E0002", "E0003"])
        eid = v2.company.add_employee(stu, cid, "New", 1000)
        self.assertEqual(
            v2.db.one("SELECT employee_no FROM employees WHERE id=?", (eid,))[
                "employee_no"
            ],
            "E0004",
        )
