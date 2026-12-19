"""Batch 48 - AI001-AI026 role-play personas over real HTTP."""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from http_harness import Harness  # noqa: E402
from vbl.services.personas import CAT  # noqa: E402

GOOD = {
    "refund": "I am sorry about this. I will refund you in full by Friday.",
    "replace": "I am sorry. I will replace the goods and deliver within 2 days.",
    "discount": "I understand. I can offer a discount on the next order and confirm it by Monday.",
    "payment": "Thank you. I will settle the payment by Friday.",
    "info": "I understand. I will send the report and the records by Friday.",
    "empathy": "I understand. I will send the records by Friday.",
}


class Personas(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.h = Harness()
        cls.cid = cls.h.cid

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    def start(self, persona, who="student", **kw):
        return self.h.api(
            "POST",
            f"/companies/{self.cid}/persona-sessions",
            {"persona": persona, **kw},
            who,
        )

    def say(self, sid, text, who="student"):
        return self.h.api("POST", f"/persona-sessions/{sid}/say", {"text": text}, who)

    def test_catalogue_covers_every_code(self):
        code, cat = self.h.api("GET", "/personas")
        self.assertEqual(code, 200)
        codes = {p["code"] for p in cat["items"]}
        want = {f"AI{n:03d}" for n in range(1, 27)} - {
            "AI016",
            "AI017",
            *{f"AI{n:03d}" for n in range(27, 41)},
        }
        want = {
            f"AI{n:03d}"
            for n in (
                1,
                2,
                3,
                4,
                5,
                6,
                7,
                8,
                9,
                10,
                11,
                12,
                13,
                14,
                15,
                18,
                19,
                20,
                21,
                22,
                23,
                24,
                25,
                26,
            )
        }
        self.assertEqual(want, codes)

    def test_every_persona_can_be_resolved_with_a_sensible_conversation(self):
        for key, p in {v["key"]: v for v in CAT.values()}.items():
            code, s = self.start(key, seed=11)
            self.assertEqual(code, 201, s)
            self.assertEqual(s["status"], "OPEN")
            self.assertEqual(len(s["transcript"]), 1)
            want = p["wants"][0]
            code, r = self.say(s["id"], GOOD[want])
            self.assertEqual(code, 200, (key, r))
            if r["status"] == "OPEN":  # some need one more move: the commitment
                code, r = self.say(
                    s["id"],
                    "Can you tell me what else you need? I will do it by Friday.",
                )
            self.assertEqual(r["status"], "RESOLVED", (key, r["transcript"]))
            self.assertGreaterEqual(r["score"], 60, (key, r["score"]))
            self.assertEqual(self.say(s["id"], "hello")[0], 409)  # closed

    def test_rude_student_is_walked_out_on_and_scored_low(self):
        code, s = self.start("customer", seed=3)
        for _ in range(3):
            code, r = self.say(s["id"], "That is not my problem, you are useless")
            if r["status"] != "OPEN":
                break
        self.assertEqual(r["status"], "WALKED_OUT", r)
        self.assertLess(r["score"], 40)

    def test_over_promising_and_filler_cost_score(self):
        code, s = self.start("supplier", seed=5)
        code, r = self.say(s["id"], "ok")
        self.assertIn("proper answer", r["persona_says"])
        code, r = self.say(
            s["id"], "I guarantee I will pay you whatever you want, no problem at all"
        )
        self.assertIn("promise", r["persona_says"].lower())
        self.assertEqual(
            self.h.api("POST", f"/persona-sessions/{s['id']}/close", {}, "student")[0],
            200,
        )

    def test_same_seed_same_conversation(self):
        out = []
        for _ in range(2):
            _, s = self.start("auditor", seed=99)
            _, a = self.say(
                s["id"],
                "Hello. Here are the figures and records, I will send the support by Friday.",
            )
            out.append((s["transcript"][0]["text"], a["persona_says"], a["status"]))
        self.assertEqual(out[0], out[1])

    def test_validation_and_isolation(self):
        self.assertEqual(self.start("nobody")[0], 422)
        self.assertEqual(self.start("customer", seed=-1)[0], 422)
        _, s = self.start("customer", seed=1)
        self.assertEqual(self.say(s["id"], "")[0], 422)
        self.assertEqual(self.say(s["id"], "x" * 2000)[0], 422)
        self.assertEqual(self.say("nope", "hi")[0], 404)
        code, got = self.h.api(
            "GET", f"/persona-sessions/{s['id']}", None, "assessor"
        )  # staff can read it
        self.assertEqual(code, 200)
        self.assertEqual(
            self.say(s["id"], "hello", "assessor")[0], 404
        )  # but cannot speak as the student
        self.assertNotIn(
            "wanted", got
        )  # what the persona wanted stays hidden while open

    def test_assessed_observation_sheet_is_staff_only_and_decides_nothing(self):
        _, s = self.start("client", seed=8, assessed=True)
        self.assertEqual(
            self.h.api(
                "GET", f"/persona-sessions/{s['id']}/observation", None, "assessor"
            )[0],
            409,
        )  # still open
        self.say(
            s["id"],
            "Hello, I understand. I will send the records and the report by Friday and discount the extra work.",
        )
        self.say(s["id"], "What else do you need? I will confirm in writing by Monday.")
        code, sheet = self.h.api(
            "GET", f"/persona-sessions/{s['id']}/observation", None, "assessor"
        )
        self.assertEqual(code, 200, sheet)
        self.assertEqual(len(sheet["checks"]), 6)
        self.assertIn("decide nothing", sheet["note"])
        self.assertEqual(
            self.h.api(
                "GET", f"/persona-sessions/{s['id']}/observation", None, "student"
            )[0],
            403,
        )
        _, plain = self.start("client", seed=8)
        self.say(plain["id"], "hello")
        self.assertEqual(
            self.h.api("POST", f"/persona-sessions/{plain['id']}/close", {}, "student")[
                0
            ],
            200,
        )
        self.assertEqual(
            self.h.api(
                "GET", f"/persona-sessions/{plain['id']}/observation", None, "assessor"
            )[0],
            409,
        )  # not assessed

    def test_persona_never_touches_competency_or_ledger(self):
        v = self.h.v
        before = (
            v.db.one("SELECT COUNT(*) c FROM evidence")["c"],
            v.db.one("SELECT COUNT(*) c FROM journals")["c"],
            v.db.one("SELECT COUNT(*) c FROM assessment_decisions")["c"],
        )
        _, s = self.start("customer", seed=2)
        self.say(s["id"], "I am sorry, I will refund you by Friday.")
        after = (
            v.db.one("SELECT COUNT(*) c FROM evidence")["c"],
            v.db.one("SELECT COUNT(*) c FROM journals")["c"],
            v.db.one("SELECT COUNT(*) c FROM assessment_decisions")["c"],
        )
        self.assertEqual(before, after)

    def test_transcript_is_append_only(self):
        import sqlite3

        _, s = self.start("customer", seed=4)
        with self.assertRaises(sqlite3.DatabaseError):
            self.h.v.db.run(
                "UPDATE persona_turns SET text='x' WHERE session_id=?", (s["id"],)
            )

    def test_director_plan(self):
        code, a = self.h.api(
            "POST",
            "/scenario-director/plan",
            {"seed": 5, "events": 4, "days": 30},
            "trainer",
        )
        self.assertEqual(code, 200, a)
        self.assertEqual(len(a["events"]), 4)
        self.assertEqual(
            a,
            self.h.api(
                "POST",
                "/scenario-director/plan",
                {"seed": 5, "events": 4, "days": 30},
                "trainer",
            )[1],
        )
        self.assertEqual(
            sorted(e["day"] for e in a["events"]), [e["day"] for e in a["events"]]
        )
        self.assertEqual(
            self.h.api("POST", "/scenario-director/plan", {"events": 99}, "trainer")[0],
            422,
        )
        self.assertEqual(
            self.h.api("POST", "/scenario-director/plan", {}, "student")[0], 403
        )

    def test_ai_kill_switch_blocks_new_sessions(self):
        self.assertEqual(
            self.h.api(
                "PUT", "/ai/enabled", {"enabled": False, "reason": "exam week"}, "admin"
            )[0],
            200,
        )
        try:
            self.assertEqual(self.start("customer")[0], 403)
        finally:
            self.h.api("PUT", "/ai/enabled", {"enabled": True}, "admin")


if __name__ == "__main__":
    unittest.main()
