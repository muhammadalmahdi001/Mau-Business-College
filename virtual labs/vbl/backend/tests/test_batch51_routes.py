"""Batch 51 - the four routes added so the frontend could be finished: export list, retention read-back, decided attempts, placement_competency listing."""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from http_harness import Harness  # noqa: E402


class Batch51Routes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.h = Harness()

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    def api(self, m, p, b=None, w="admin"):
        return self.h.api(m, p, b, w)

    def test_export_list_scoping_and_filter(self):
        code, req = self.api(
            "POST", "/privacy/exports", {"reason": "my copy"}, "student"
        )
        self.assertEqual(code, 201, req)
        mine = self.api("GET", "/privacy/exports", None, "student")[1]["items"]
        self.assertIn(req["id"], [r["id"] for r in mine])
        self.assertTrue(
            all(
                r["requested_by"] == self.h.w["student"].user_id
                or r["subject_user_id"] == self.h.w["student"].user_id
                for r in mine
            )
        )
        everyone = self.api("GET", "/privacy/exports")[1]["items"]
        self.assertIn(req["id"], [r["id"] for r in everyone])
        self.assertEqual(self.api("GET", "/privacy/exports?status=BAD")[0], 422)
        self.assertTrue(
            all(
                r["status"] == "REQUESTED"
                for r in self.api("GET", "/privacy/exports?status=REQUESTED")[1][
                    "items"
                ]
            )
        )
        for r in everyone:  # the exported data is never part of a listing
            self.assertNotIn("data", r)
            self.assertNotIn("payload", r)

    def test_retention_read_back(self):
        self.assertEqual(self.api("GET", "/privacy/retention", None, "student")[0], 403)
        self.assertEqual(
            self.api("PUT", "/privacy/retention/error_log", {"days": 30})[0], 200
        )
        body = self.api("GET", "/privacy/retention")[1]
        self.assertIn("error_log", body["subjects"])
        self.assertIn(
            30, [r["days"] for r in body["items"] if r["subject"] == "error_log"]
        )

    def test_decided_attempts_staff_see_all_student_sees_own(self):
        w, v = self.h.w, self.h.v
        prog = self.api("POST", "/programmes", {"code": "P51", "name": "P"})[1]["id"]
        unit = self.api(
            "POST", f"/programmes/{prog}/units", {"code": "U51", "name": "U"}
        )[1]["id"]
        comp = self.api(
            "POST",
            f"/units/{unit}/competencies",
            {"code": "C-51", "title": "Reconcile"},
        )[1]["id"]
        v.assessment.create_rubric(
            w["admin"], comp, "R", [{"id": "d", "description": "D"}], max_attempts=3
        )
        ev = self.api(
            "POST",
            "/evidence",
            {
                "competency_id": comp,
                "title": "E",
                "content": "work",
                "source_type": "SUBMISSION",
                "source_ref": "r",
            },
            "student",
        )[1]["id"]
        sub = self.api("POST", f"/assessments/submit/{ev}", {}, "student")[1]
        att = {
            "id": sub.get("attempt_id")
            or sub.get("id")
            or self.api("GET", "/assessments/pending", None, "assessor")[1][0]["id"]
        }
        self.assertEqual(
            self.api("GET", "/assessments/decided", None, "assessor")[1]["items"], []
        )  # still pending: not listed
        self.assertEqual(
            self.api(
                "POST",
                f"/assessments/{att['id']}/decision",
                {"criteria_results": {"d": True}, "feedback": ""},
                "assessor",
            )[0],
            200,
        )
        staff = self.api("GET", "/assessments/decided", None, "assessor")[1]["items"]
        self.assertEqual([r["id"] for r in staff], [att["id"]])
        self.assertEqual(staff[0]["outcome"], "COMPETENT")
        self.assertFalse(staff[0]["feedback_released"])
        self.assertEqual(
            [
                r["id"]
                for r in self.api("GET", "/assessments/decided", None, "student")[1][
                    "items"
                ]
            ],
            [att["id"]],
        )
        other = self.h.v.platform.create_user(
            w["admin"], "other51@demo.test", "Other", "Str0ngPassw0rd", "student"
        )
        import http_harness

        http_harness.EMAILS["other51@demo.test"] = "other51@demo.test"
        self.h.tokens["other51@demo.test"] = self.api(
            "POST",
            "/auth/login",
            {"email": "other51@demo.test", "password": "Str0ngPassw0rd"},
            None,
        )[1]["token"]
        self.assertEqual(
            self.api("GET", "/assessments/decided", None, "other51@demo.test")[1][
                "items"
            ],
            [],
        )  # another student sees nothing of it
        self.assertEqual(self.api("GET", "/assessments/decided?limit=0")[0], 422)
        self.assertEqual(self.api("GET", "/assessments/decided?limit=abc")[0], 422)

    def test_placement_competency_is_a_listable_kind(self):
        cid = self.h.w["cid"]
        emp = self.api(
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
            "trainer",
        )[1]["id"]
        self.api(
            "POST",
            f"/institution-records/{emp}/transition",
            {"to_status": "VERIFIED", "reason": "ok"},
        )
        pid = self.api(
            "POST",
            "/attachments/placements",
            {
                "student": self.h.w["student"].user_id,
                "employer": emp,
                "start_date": "2026-05-01",
                "end_date": "2026-08-01",
            },
            "student",
        )[1]["id"]
        code, listed = self.api(
            "GET",
            f"/attachments/placements/{pid}/placement_competency",
            None,
            "student",
        )
        self.assertEqual(code, 200, listed)
        self.assertEqual(
            self.api(
                "GET", f"/attachments/placements/{pid}/not_a_kind", None, "student"
            )[0],
            422,
        )


if __name__ == "__main__":
    unittest.main()
