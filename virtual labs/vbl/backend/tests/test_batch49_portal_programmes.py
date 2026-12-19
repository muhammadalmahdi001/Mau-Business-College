"""Batch 49 - employer portal (IN012) and programme manager (AD010), checked over real HTTP as the people who use them."""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from http_harness import Harness, PW  # noqa: E402


class Portal(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.h = Harness()

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    def ok(self, who, m, p, b=None, code=None):
        c, body = self.h.api(m, p, b, who)
        self.assertEqual(c, code or (201 if m == "POST" else 200), (who, m, p, body))
        return body

    def test_employer_supervisor_flow(self):
        h = self.h
        sid = h.w["student"].user_id
        emp = self.ok(
            "trainer",
            "POST",
            "/institution-records",
            {
                "kind": "employer",
                "data": {
                    "name": "Acme",
                    "contact_person": "Jo",
                    "email": "jo@acme.test",
                    "sector": "Retail",
                },
            },
        )["id"]
        emp2 = self.ok(
            "trainer",
            "POST",
            "/institution-records",
            {
                "kind": "employer",
                "data": {
                    "name": "Other",
                    "contact_person": "Al",
                    "email": "al@other.test",
                    "sector": "Retail",
                },
            },
        )["id"]
        for e in (emp, emp2):
            self.ok(
                "admin",
                "POST",
                f"/institution-records/{e}/transition",
                {"to_status": "VERIFIED", "reason": "checked"},
                code=200,
            )
        sup = self.ok(
            "trainer",
            "POST",
            "/institution-records",
            {
                "kind": "supervisor",
                "data": {"employer": emp, "name": "Sam", "email": "sam@acme.test"},
            },
        )["id"]
        sup2 = self.ok(
            "trainer",
            "POST",
            "/institution-records",
            {
                "kind": "supervisor",
                "data": {"employer": emp2, "name": "Alex", "email": "alex@other.test"},
            },
        )["id"]
        mine = self.ok(
            "student",
            "POST",
            "/attachments/placements",
            {
                "student": sid,
                "employer": emp,
                "supervisor": sup,
                "start_date": "2026-05-01",
                "end_date": "2026-08-01",
            },
        )["id"]
        theirs = self.ok(
            "student",
            "POST",
            "/attachments/placements",
            {
                "student": sid,
                "employer": emp2,
                "supervisor": sup2,
                "start_date": "2026-09-01",
                "end_date": "2026-12-01",
            },
        )["id"]
        for p in (mine, theirs):
            self.ok(
                "trainer", "POST", f"/attachments/placements/{p}/approve", {}, code=200
            )
            self.ok(
                "trainer", "POST", f"/attachments/placements/{p}/activate", {}, code=200
            )
        self.assertEqual(
            self.h.api(
                "POST",
                f"/attachments/supervisors/{sup}/account",
                {"password": PW},
                "student",
            )[0],
            403,
        )  # only staff provision
        self.ok(
            "admin", "POST", f"/attachments/supervisors/{sup}/account", {"password": PW}
        )
        self.assertEqual(
            self.h.api(
                "POST",
                f"/attachments/supervisors/{sup}/account",
                {"password": PW},
                "admin",
            )[0],
            409,
        )  # once
        h.tokens["sam"] = self.ok(
            None,
            "POST",
            "/auth/login",
            {"email": "sam@acme.test", "password": PW},
            code=200,
        )["token"]
        import http_harness

        http_harness.EMAILS["sam"] = "sam@acme.test"
        att = self.ok(
            "student",
            "POST",
            f"/attachments/placements/{mine}/attendance",
            {"date": "2026-05-04", "hours": 8},
        )
        log = self.ok(
            "student",
            "POST",
            f"/attachments/placements/{mine}/logbook",
            {"date": "2026-05-04", "activities": "Till", "learning": "Cash"},
        )
        inbox = self.ok("sam", "GET", "/employer/inbox")
        self.assertEqual(
            {p["id"] for p in inbox["placements"]},
            {mine},
            "a supervisor sees only the placements that name them",
        )
        self.assertTrue(any(x["id"] == att["id"] for x in inbox["pending"]))
        self.ok(
            "sam", "POST", f"/attachments/attendance/{att['id']}/verify", {}, code=200
        )
        self.ok(
            "student", "POST", f"/attachments/logbook/{log['id']}/submit", {}, code=200
        )
        self.ok(
            "sam", "POST", f"/attachments/logbook/{log['id']}/sign-off", {}, code=200
        )
        code, _ = self.h.api(
            "POST",
            f"/attachments/placements/{theirs}/attendance",
            {"date": "2026-09-05", "hours": 8},
            "sam",
        )
        self.assertIn(code, (403, 404))  # not their placement
        self.assertIn(
            self.h.api("GET", f"/companies/{h.cid}/journals", None, "sam")[0],
            (403, 404),
        )  # no company screens
        self.ok(
            "sam",
            "POST",
            f"/attachments/placements/{mine}/feedback",
            {"rating": 4, "comments": "Reliable"},
        )
        self.ok(
            "sam",
            "POST",
            f"/attachments/placements/{mine}/assessment",
            {
                "ratings": [{"criterion": "Punctuality", "rating": 5}],
                "comments": "Good",
            },
        )
        s = self.ok("sam", "GET", f"/attachments/placements/{mine}/summary")
        self.assertTrue(s["assessment_submitted"] and s["feedback_submitted"], s)


class Programmes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.h = Harness()

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    def test_programme_manager(self):
        a = lambda m, p, b=None, w="admin": self.h.api(m, p, b, w)  # noqa: E731
        code, pr = a(
            "POST",
            "/programmes",
            {"name": "Diploma in Business", "level": "6", "code": "DBM6"},
        )
        self.assertEqual(code, 201, pr)
        self.assertEqual(
            a(
                "POST",
                "/programmes",
                {"name": "x", "level": "6", "code": "Z"},
                "student",
            )[0],
            403,
        )
        code, u = a(
            "POST",
            f"/programmes/{pr['id']}/units",
            {"name": "Bookkeeping", "code": "BK1"},
        )
        self.assertEqual(code, 201, u)
        code, ch = a("POST", f"/programmes/{pr['id']}/cohorts", {"name": "2026 Intake"})
        self.assertEqual(code, 201, ch)
        code, up = a(
            "PUT", f"/programmes/{pr['id']}", {"name": "Diploma in Business Management"}
        )
        self.assertEqual(code, 200, up)
        code, lst = a("GET", "/programmes")
        self.assertTrue(any(p["id"] == pr["id"] for p in lst["items"]), lst)
        code, units = a("GET", f"/programmes/{pr['id']}/units")
        self.assertEqual([x["code"] for x in units["items"]], ["BK1"], units)


if __name__ == "__main__":
    unittest.main()
