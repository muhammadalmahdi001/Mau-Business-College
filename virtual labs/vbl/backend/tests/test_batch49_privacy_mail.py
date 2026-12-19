"""Batch 49 - erasure workflow (SXSEC018) and event-driven e-mail (IN004) over real HTTP."""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import http_harness  # noqa: E402
from http_harness import Harness, PW  # noqa: E402


class Erasure(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.h = Harness()

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    def api(self, m, p, b=None, w="admin"):
        return self.h.api(m, p, b, w)

    def new_student(self, email):
        uid = self.h.v.platform.create_user(
            self.h.w["admin"], email, "Temp Student", PW, "student"
        )
        http_harness.EMAILS[email] = email
        return uid

    def test_full_erasure_flow(self):
        uid = self.new_student("gone@demo.test")
        tok = self.api(
            "POST", "/auth/login", {"email": "gone@demo.test", "password": PW}, None
        )[1]["token"]
        self.h.tokens["gone@demo.test"] = tok
        code, req = self.api(
            "POST",
            "/privacy/erasures",
            {"reason": "Leaving the programme"},
            "gone@demo.test",
        )
        self.assertEqual(code, 201, req)
        self.assertEqual(
            self.api(
                "POST", "/privacy/erasures", {"reason": "again"}, "gone@demo.test"
            )[0],
            409,
        )  # one open request
        self.assertEqual(
            self.api(
                "POST",
                f"/privacy/erasures/{req['id']}/decision",
                {"approve": True},
                "gone@demo.test",
            )[0],
            403,
        )  # not a student's call
        self.assertEqual(
            self.api("POST", f"/privacy/erasures/{req['id']}/execute", {})[0], 409
        )  # not approved yet
        self.assertEqual(
            self.api(
                "POST", f"/privacy/erasures/{req['id']}/decision", {"approve": False}
            )[0],
            422,
        )  # a reason to refuse
        mine = self.api("GET", "/privacy/erasures", None, "gone@demo.test")[1]["items"]
        self.assertEqual([r["id"] for r in mine], [req["id"]])
        self.assertEqual(
            self.api(
                "POST", f"/privacy/erasures/{req['id']}/decision", {"approve": True}
            )[1]["status"],
            "APPROVED",
        )
        code, done = self.api("POST", f"/privacy/erasures/{req['id']}/execute", {})
        self.assertEqual(code, 200, done)
        self.assertEqual(done["status"], "COMPLETED")
        self.assertTrue(done["erased"] and done["retained"])
        self.assertEqual(
            self.api(
                "POST", "/auth/login", {"email": "gone@demo.test", "password": PW}, None
            )[0],
            401,
        )  # cannot sign in
        self.assertEqual(
            self.api("GET", "/privacy/consents", None, "gone@demo.test")[0], 401
        )  # old token is revoked
        u = self.h.v.db.one("SELECT email,name,active FROM users WHERE id=?", (uid,))
        self.assertEqual((u["name"], u["active"]), ("Erased person", 0))
        self.assertNotIn("gone@", u["email"])
        self.assertEqual(
            self.api("POST", f"/privacy/erasures/{req['id']}/execute", {})[0], 409
        )  # only once
        from vbl.audit import verify_chain

        self.assertTrue(verify_chain(self.h.v.db)[0])  # the audit trail is intact

    def test_refusals(self):
        code, body = self.api(
            "POST",
            "/privacy/erasures",
            {"reason": "x", "user_id": self.h.w["admin"].user_id},
        )
        self.assertEqual(code, 201, body)  # an admin may ask for another person...
        self.assertEqual(
            self.api(
                "POST", f"/privacy/erasures/{body['id']}/decision", {"approve": True}
            )[0],
            403,
        )  # ...but not decide their own request
        code, blk = self.api(
            "GET", f"/privacy/erasures/blockers?user_id={self.h.w['admin'].user_id}"
        )
        self.assertEqual(code, 200)
        self.assertTrue(any("administrators" in x for x in blk["blockers"]), blk)
        st = self.h.w["student"].user_id
        self.assertEqual(
            self.api(
                "GET", f"/privacy/erasures/blockers?user_id={st}", None, "student"
            )[0],
            403,
        )

    def test_open_assessment_blocks_then_decision_mails_and_unblocks(self):
        from helpers49 import seed_attempt
        from vbl.security import Actor

        uid = self.new_student("busy@demo.test")
        st = Actor(uid, self.h.inst, "student")
        comp, att, ev = seed_attempt(self.h, "E1", st)
        req = self.api(
            "POST", "/privacy/erasures", {"reason": "leaving", "user_id": uid}
        )[1]["id"]
        self.assertEqual(
            self.api(
                "POST", f"/privacy/erasures/{req}/decision", {"approve": True}, "root"
            )[0],
            403,
        )  # platform admin has no institution rights here
        self.assertEqual(
            self.api(
                "POST",
                f"/privacy/erasures/{req}/decision",
                {"approve": True},
                "trainer",
            )[0],
            403,
        )
        code, blk = self.api("GET", f"/privacy/erasures/blockers?user_id={uid}")
        self.assertTrue(any("assessment" in x for x in blk["blockers"]), blk)
        self.h.v.assessment.start_review(self.h.w["assessor"], att)
        self.h.v.assessment.decide(
            self.h.w["assessor"], att, {"d": True, "a": True}, "Good"
        )
        self.assertEqual(
            self.api("GET", f"/privacy/erasures/blockers?user_id={uid}")[1]["blockers"],
            [],
        )


class EventMail(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.h = Harness()
        cls.h.api(
            "PUT",
            "/email/settings",
            {"from_address": "lab@demo.test", "allowed_domains": ["demo.test"]},
            "admin",
        )

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    def outbox(self, kind=None):
        rows = self.h.v.db.all("SELECT * FROM email_outbox ORDER BY created_ts, rowid")
        return [r for r in rows if not kind or r["kind"].startswith(kind)]

    def test_export_decision_is_mailed_once_and_respects_opt_out(self):
        st = self.h.api("POST", "/privacy/exports", {"reason": "my copy"}, "student")[
            1
        ]["id"]
        self.assertEqual(
            self.h.api(
                "POST", f"/privacy/exports/{st}/decision", {"approve": True}, "admin"
            )[0],
            200,
        )
        rows = self.outbox("event:export.decide")
        self.assertEqual(len(rows), 1, rows)
        self.assertEqual(rows[0]["to_address"], "student@demo.test")
        self.assertIn("approved", rows[0]["subject"])
        # opt out, then a second decision sends nothing
        self.assertEqual(
            self.h.api(
                "POST",
                "/privacy/consents",
                {"purpose": "email_notices", "granted": False},
                "student",
            )[0],
            201,
        )
        st2 = self.h.api("POST", "/privacy/exports", {"reason": "another"}, "student")[
            1
        ]["id"]
        self.h.api(
            "POST",
            f"/privacy/exports/{st2}/decision",
            {"approve": False, "reason": "no"},
            "admin",
        )
        self.assertEqual(len(self.outbox("event:export.decide")), 1)
        self.h.api(
            "POST",
            "/privacy/consents",
            {"purpose": "email_notices", "granted": True},
            "student",
        )

    def test_nothing_queued_when_email_is_off_or_domain_not_allowed(self):
        self.h.api(
            "PUT",
            "/email/settings",
            {"from_address": "lab@demo.test", "allowed_domains": ["elsewhere.test"]},
            "admin",
        )
        n = len(self.outbox())
        st = self.h.api("POST", "/privacy/exports", {"reason": "x"}, "student")[1]["id"]
        self.assertEqual(
            self.h.api(
                "POST", f"/privacy/exports/{st}/decision", {"approve": True}, "admin"
            )[0],
            200,
        )  # the business action still succeeds
        self.assertEqual(len(self.outbox()), n)
        self.h.api(
            "PUT",
            "/email/settings",
            {"from_address": "lab@demo.test", "allowed_domains": ["demo.test"]},
            "admin",
        )

    def test_assessment_decision_is_mailed_to_the_student(self):
        from helpers49 import seed_attempt

        comp, att, ev = seed_attempt(self.h, "E2")
        self.h.v.assessment.start_review(self.h.w["assessor"], att)
        self.h.v.assessment.decide(
            self.h.w["assessor"], att, {"d": True, "a": False}, "Close"
        )
        rows = [r for r in self.outbox("event:assessment.decide") if r["ref"] == att]
        self.assertEqual(len(rows), 1)
        self.assertIn("not yet competent", rows[0]["body"])
        self.assertEqual(rows[0]["to_address"], "student@demo.test")

    def test_placement_and_erasure_notices(self):
        h = self.h
        emp = h.api(
            "POST",
            "/institution-records",
            {
                "kind": "employer",
                "data": {
                    "name": "Mailco",
                    "contact_person": "J",
                    "email": "j@mailco.test",
                    "sector": "Retail",
                },
            },
            "trainer",
        )[1]["id"]
        h.api(
            "POST",
            f"/institution-records/{emp}/transition",
            {"to_status": "VERIFIED", "reason": "ok"},
            "admin",
        )
        pid = h.api(
            "POST",
            "/attachments/placements",
            {
                "student": h.w["student"].user_id,
                "employer": emp,
                "start_date": "2026-05-01",
                "end_date": "2026-08-01",
            },
            "student",
        )[1]["id"]
        self.assertEqual(
            h.api("POST", f"/attachments/placements/{pid}/approve", {}, "trainer")[0],
            200,
        )
        rows = self.outbox("event:placement.approved")
        self.assertEqual(len(rows), 1, rows)
        self.assertEqual(rows[0]["to_address"], "student@demo.test")
        r = h.api("POST", "/privacy/erasures", {"reason": "bye"}, "student")[1]["id"]
        h.api(
            "POST",
            f"/privacy/erasures/{r}/decision",
            {"approve": False, "reason": "still enrolled"},
            "admin",
        )
        self.assertEqual(len(self.outbox("event:erasure.decide")), 1)


if __name__ == "__main__":
    unittest.main()
