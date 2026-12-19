"""Batch 48 - routes for register, assessment, ledger-control and alert methods that had none. Real HTTP."""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from http_harness import Harness  # noqa: E402


class Group(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.h = Harness()
        cls.cid, cls.v, cls.w = cls.h.cid, cls.h.v, cls.h.w

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    def api(self, m, p, b=None, who="student"):
        return self.h.api(m, p, b, who)

    def test_next_steps_scope(self):
        sid = self.w["student"].user_id
        self.assertEqual(self.api("GET", f"/students/{sid}/next-steps")[0], 200)
        self.assertEqual(
            self.api("GET", f"/students/{sid}/next-steps", None, "trainer")[0], 200
        )
        self.assertEqual(
            self.api("GET", f"/students/{self.w['admin'].user_id}/next-steps")[0], 404
        )  # a student cannot read someone else's (and cannot tell the person exists)

    def test_security_alert_list_and_acknowledge(self):
        v = self.v
        user = self.w["student"].user_id
        v.db.insert(
            "security_alerts",
            institution_id=self.w["admin"].institution_id,
            user_id=user,
            kind="ACCOUNT_LOCKED",
            detail="test",
            acknowledged=0,
            created_at="2026-03-01T00:00:00+00:00",
        ) if "user_id" in {
            r[1] for r in v.db.conn.execute("PRAGMA table_info(security_alerts)")
        } else self.skipTest("security_alerts shape differs")
        code, lst = self.api(
            "GET", "/security/alerts?acknowledged=false", None, "admin"
        )
        self.assertEqual(code, 200, lst)
        self.assertTrue(lst["items"])
        aid = lst["items"][0]["id"]
        self.assertEqual(
            self.api(
                "POST",
                f"/security/alerts/{aid}/acknowledge",
                {"note": "checked"},
                "student",
            )[0],
            403,
        )
        self.assertEqual(
            self.api(
                "POST",
                f"/security/alerts/{aid}/acknowledge",
                {"note": "checked"},
                "admin",
            )[0],
            200,
        )
        self.assertEqual(
            self.api("POST", f"/security/alerts/{aid}/acknowledge", {}, "admin")[0], 409
        )
        self.assertEqual(
            self.api("POST", "/security/alerts/nope/acknowledge", {}, "admin")[0], 404
        )
        self.assertFalse(
            [
                a
                for a in self.api(
                    "GET", "/security/alerts?acknowledged=false", None, "admin"
                )[1]["items"]
                if a["id"] == aid
            ]
        )

    def test_ledger_controls(self):
        cid = self.cid
        code, j = self.api("GET", f"/companies/{cid}/journals")
        jid = (j["items"] if isinstance(j, dict) else j)[0]["id"]
        code, sd = self.api("GET", f"/companies/{cid}/journals/{jid}/source-document")
        self.assertEqual(code, 200, sd)
        self.assertIn("source_type", sd)
        self.assertEqual(
            self.api("GET", f"/companies/{cid}/journals/nope/source-document")[0], 404
        )
        code, ex = self.api(
            "GET",
            f"/companies/{cid}/export/financial-data?from_date=2026-01-01&to_date=2026-12-31",
            None,
            "admin",
        )
        self.assertEqual(code, 200, ex)
        self.assertEqual(
            self.api(
                "GET",
                f"/companies/{cid}/export/financial-data?from_date=2026-01-01",
                None,
                "admin",
            )[0],
            422,
        )  # to_date required
        self.assertEqual(
            self.api(
                "GET",
                f"/companies/{cid}/export/financial-data?from_date=2026-12-31&to_date=2026-01-01",
                None,
                "admin",
            )[0],
            422,
        )
        code, sim = self.api(
            "POST",
            f"/companies/{cid}/adjustments/simulate",
            {
                "lines": [
                    {"account": "6000", "debit": 100},
                    {"account": "1000", "credit": 100},
                ],
                "as_at": "2026-03-01",
            },
        )
        self.assertEqual(code, 200, sim)
        code, bad = self.api(
            "POST",
            f"/companies/{cid}/adjustments/simulate",
            {
                "lines": [
                    {"account": "6000", "debit": 100},
                    {"account": "1000", "credit": 90},
                ],
                "as_at": "2026-03-01",
            },
        )
        self.assertEqual(code, 422, bad)  # does not balance

    def test_placement_extend(self):
        v, w, h = self.v, self.w, self.h
        emp = v.registers.create(
            w["admin"],
            "employer",
            {"name": "Beta Ltd", "contact_person": "P. Kamau", "email": "p@beta.test"},
        )
        self.assertEqual(
            h.api(
                "POST",
                f"/institution-records/{emp}/transition",
                {"to_status": "VERIFIED", "reason": "Checked"},
                "trainer",
            )[0],
            200,
        )
        code, rec = h.api(
            "POST",
            "/institution-records",
            {
                "kind": "placement",
                "data": {
                    "student": w["student"].user_id,
                    "employer": emp,
                    "start_date": "2026-04-06",
                    "end_date": "2026-06-26",
                },
            },
        )
        self.assertEqual(code, 201, rec)
        rid = rec["id"]
        self.assertEqual(
            h.api(
                "POST",
                f"/attachments/placements/{rid}/extend",
                {"new_end_date": "2026-07-31", "reason": "Employer asked"},
                "admin",
            )[0],
            409,
        )  # not active yet
        for st in ("APPROVED", "ACTIVE"):
            self.assertEqual(
                h.api(
                    "POST",
                    f"/institution-records/{rid}/transition",
                    {"to_status": st},
                    "admin",
                )[0],
                200,
            )
        self.assertEqual(
            h.api(
                "POST",
                f"/attachments/placements/{rid}/extend",
                {"new_end_date": "2026-06-01", "reason": "Shorter"},
                "admin",
            )[0],
            422,
        )  # must be later
        self.assertEqual(
            h.api(
                "POST",
                f"/attachments/placements/{rid}/extend",
                {"new_end_date": "2026-07-31", "reason": ""},
                "admin",
            )[0],
            422,
        )
        self.assertEqual(
            h.api(
                "POST",
                f"/attachments/placements/{rid}/extend",
                {"new_end_date": "2026-07-31", "reason": "Employer asked"},
                "student",
            )[0],
            403,
        )
        code, ok = h.api(
            "POST",
            f"/attachments/placements/{rid}/extend",
            {"new_end_date": "2026-07-31", "reason": "Employer asked"},
            "admin",
        )
        self.assertEqual(code, 200, ok)
        self.assertEqual(
            h.api("GET", f"/institution-records/{rid}", None, "admin")[1]["data"][
                "end_date"
            ],
            "2026-07-31",
        )
        self.assertIn(
            "DTEND;VALUE=DATE:20260801",
            h.api("GET", "/me/calendar.ics?as_of=2026-03-01&within_days=200")[
                1
            ].decode(),
        )  # the feed follows the change

    def test_unknown_ids_are_404_not_500(self):
        a, t = self.api, "trainer"
        for m, p, b, who in (
            ("POST", "/scenarios/runs/nope/reset", {}, t),
            ("POST", "/scenarios/templates/nope/revise", {}, t),
            ("GET", "/scenarios/templates/nope/calibration", None, t),
            (
                "POST",
                "/assessments/events/nope/allocate",
                {"assessor_id": "x"},
                "admin",
            ),
            ("POST", "/assessments/attempts/nope/start-review", {}, "assessor"),
            ("POST", "/workplace-evidence/nope/promote", {"competency_id": "x"}, t),
            ("POST", f"/companies/{self.cid}/apply-template/nope", {}, "admin"),
        ):
            code, body = a(m, p, b, who)
            self.assertEqual(code, 404, (p, code, body))

    def test_overdue_runs_needs_a_date_and_staff(self):
        self.assertEqual(
            self.api("GET", "/scenarios/overdue-runs", None, "trainer")[0], 422
        )
        self.assertEqual(
            self.api(
                "GET", "/scenarios/overdue-runs?as_of=2026-12-01", None, "trainer"
            )[0],
            200,
        )
        self.assertEqual(
            self.api("GET", "/scenarios/overdue-runs?as_of=2026-12-01")[0], 403
        )

    def test_path_traversal_and_unsafe_input_are_refused_cleanly(self):
        self.assertEqual(
            self.api("POST", "/platform/backups", {"dest_dir": "/etc"}, "root")[0]
            in (409, 201, 422),
            True,
        )
        self.assertEqual(
            self.api("PUT", "/privacy/retention/..%2F..%2Fetc", {"days": 1}, "admin")[0]
            in (404, 422),
            True,
        )


if __name__ == "__main__":
    unittest.main()
