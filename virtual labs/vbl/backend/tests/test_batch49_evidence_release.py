"""Batch 49 - AI030 feedback release and AI006 role-play evidence, over real HTTP."""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from http_harness import Harness  # noqa: E402
from helpers49 import seed_attempt  # noqa: E402


class FeedbackRelease(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.h = Harness()

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    def draft(self, tag, decide=True):
        comp, att, ev = seed_attempt(self.h, tag)
        code, d = self.h.api(
            "POST", f"/assist/evidence/{ev}/feedback-draft", {}, "assessor"
        )
        self.assertEqual(code, 201, d)
        if decide:
            self.h.v.assessment.start_review(self.h.w["assessor"], att)
            self.h.v.assessment.decide(
                self.h.w["assessor"], att, {"d": True, "a": True}, "Well done"
            )
        return att, d

    def test_release_flow(self):
        att, d = self.draft("F1")
        rel = lambda body, who="assessor": self.h.api(
            "POST", f"/assist/outputs/{d['output_id']}/release-feedback", body, who
        )  # noqa: E731
        self.assertEqual(
            self.h.api(
                "GET", f"/assessments/attempts/{att}/released-feedback", None, "student"
            )[0],
            404,
        )  # nothing yet
        self.assertEqual(
            rel({"attempt_id": att, "text": d["draft"]}, "student")[0], 403
        )
        code, body = rel({"attempt_id": att, "text": d["draft"]})
        self.assertEqual(code, 422, body)  # unedited and unchecked
        self.assertEqual(rel({"attempt_id": att, "text": "short"})[0], 422)
        code, body = rel(
            {
                "attempt_id": att,
                "text": d["draft"] + " Your working on the adjustments was clear.",
            }
        )
        self.assertEqual(code, 201, body)
        self.assertTrue(body["edited"])
        self.assertEqual(
            rel({"attempt_id": att, "text": d["draft"] + " again"})[0], 409
        )  # once only
        code, mine = self.h.api(
            "GET", f"/assessments/attempts/{att}/released-feedback", None, "student"
        )
        self.assertEqual(code, 200)
        self.assertIn("working on the adjustments", mine["text"])
        self.assertNotIn("drafted_text", mine)  # the student never sees the draft
        code, staff = self.h.api(
            "GET", f"/assessments/attempts/{att}/released-feedback", None, "assessor"
        )
        self.assertEqual(staff["drafted_text"], d["draft"])
        self.assertIsNotNone(staff["read_at"])

    def test_unedited_with_review_confirmation_and_undecided_refused(self):
        att, d = self.draft("F2", decide=False)
        code, body = self.h.api(
            "POST",
            f"/assist/outputs/{d['output_id']}/release-feedback",
            {"attempt_id": att, "text": d["draft"], "reviewed": True},
            "assessor",
        )
        self.assertEqual(code, 409, body)  # decision first
        self.h.v.assessment.start_review(self.h.w["assessor"], att)
        self.h.v.assessment.decide(
            self.h.w["assessor"], att, {"d": True, "a": True}, "ok"
        )
        code, body = self.h.api(
            "POST",
            f"/assist/outputs/{d['output_id']}/release-feedback",
            {"attempt_id": att, "text": d["draft"], "reviewed": True},
            "assessor",
        )
        self.assertEqual(code, 201, body)
        self.assertFalse(body["edited"])

    def test_draft_for_other_evidence_refused(self):
        att, d = self.draft("F3")
        att2, d2 = self.draft("F4")
        code, body = self.h.api(
            "POST",
            f"/assist/outputs/{d['output_id']}/release-feedback",
            {"attempt_id": att2, "text": "Different evidence entirely, so no."},
            "assessor",
        )
        self.assertEqual(code, 409, body)


class RolePlayEvidence(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.h = Harness()
        cls.cid = cls.h.cid

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    def closed_session(self, assessed=True):
        code, s = self.h.api(
            "POST",
            f"/companies/{self.cid}/persona-sessions",
            {"persona": "client", "seed": 8, "assessed": assessed},
            "student",
        )
        self.assertEqual(code, 201, s)
        self.h.api(
            "POST",
            f"/persona-sessions/{s['id']}/say",
            {
                "text": "Hello, I understand. I will send the records and the report by Friday and discount the extra work."
            },
            "student",
        )
        self.h.api(
            "POST",
            f"/persona-sessions/{s['id']}/say",
            {"text": "What else do you need? I will confirm in writing by Monday."},
            "student",
        )
        self.h.api("POST", f"/persona-sessions/{s['id']}/close", {}, "student")
        return s["id"]

    def test_two_person_path_to_evidence(self):
        comp, _, _ = seed_attempt(self.h, "R1")
        sid = self.closed_session()
        ep = lambda body, who="assessor": self.h.api(
            "POST", f"/persona-sessions/{sid}/endorse", body, who
        )  # noqa: E731
        self.assertEqual(
            self.h.api("POST", f"/persona-sessions/{sid}/promote", {}, "student")[0],
            409,
        )  # not endorsed yet
        self.assertEqual(
            ep(
                {"competency_id": comp, "note": "Polite, asked questions, gave dates."},
                "student",
            )[0],
            403,
        )
        self.assertEqual(
            ep(
                {
                    "competency_id": "nope",
                    "note": "Polite, asked questions, gave dates.",
                }
            )[0],
            404,
        )
        self.assertEqual(ep({"competency_id": comp, "note": "short"})[0], 422)
        code, body = ep(
            {"competency_id": comp, "note": "Polite, asked questions, gave dates."}
        )
        self.assertEqual(code, 201, body)
        self.assertEqual(
            ep({"competency_id": comp, "note": "Polite, asked questions, gave dates."})[
                0
            ],
            409,
        )  # once
        self.assertEqual(
            self.h.api("POST", f"/persona-sessions/{sid}/promote", {}, "assessor")[0],
            403,
        )  # only the student
        code, p = self.h.api("POST", f"/persona-sessions/{sid}/promote", {}, "student")
        self.assertEqual(code, 201, p)
        self.assertEqual(
            self.h.api("POST", f"/persona-sessions/{sid}/promote", {}, "student")[0],
            409,
        )
        ev = self.h.v.competency.get_evidence(self.h.w["student"], p["evidence_id"])
        self.assertEqual(ev["source_type"], "SCENARIO_ACTIVITY")
        self.assertIn("assessor_note", ev["versions"][-1]["content"])
        self.assertTrue(
            self.h.v.competency.verify_evidence(self.h.w["student"], p["evidence_id"])
        )  # hash chain holds
        code, st = self.h.api(
            "GET", f"/persona-sessions/{sid}/endorsement", None, "student"
        )
        self.assertEqual(st["status"], "PROMOTED")
        att = self.h.v.assessment.submit(
            self.h.w["student"], p["evidence_id"]
        )  # and it goes through normal assessment
        self.assertTrue(att)

    def test_unassessed_or_open_sessions_cannot_be_endorsed(self):
        comp, _, _ = seed_attempt(self.h, "R2")
        plain = self.closed_session(assessed=False)
        self.assertEqual(
            self.h.api(
                "POST",
                f"/persona-sessions/{plain}/endorse",
                {"competency_id": comp, "note": "Polite, asked questions, gave dates."},
                "assessor",
            )[0],
            409,
        )
        code, s = self.h.api(
            "POST",
            f"/companies/{self.cid}/persona-sessions",
            {"persona": "client", "seed": 9, "assessed": True},
            "student",
        )
        self.assertEqual(
            self.h.api(
                "POST",
                f"/persona-sessions/{s['id']}/endorse",
                {"competency_id": comp, "note": "Polite, asked questions, gave dates."},
                "assessor",
            )[0],
            409,
        )


if __name__ == "__main__":
    unittest.main()
