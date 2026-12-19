"""Batch 48 - privacy, retention, secrets, backups, AI governance routes and consent gating, over real HTTP."""

import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from http_harness import Harness  # noqa: E402


class Governance(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.h = Harness()

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    def api(self, m, p, b=None, who="student"):
        return self.h.api(m, p, b, who)

    # ---- consent
    def test_consent_record_status_and_withdrawal_gates_personas(self):
        cid = self.h.cid
        self.assertEqual(
            self.api(
                "POST", f"/companies/{cid}/persona-sessions", {"persona": "customer"}
            )[0],
            201,
        )  # never answered: allowed
        self.assertEqual(
            self.api(
                "POST",
                "/privacy/consents",
                {"purpose": "ai_practice", "granted": False},
            )[0],
            201,
        )
        code, st = self.api("GET", "/privacy/consents")
        self.assertFalse(st["consents"]["ai_practice"]["granted"])
        code, body = self.api(
            "POST", f"/companies/{cid}/persona-sessions", {"persona": "customer"}
        )
        self.assertEqual(code, 403, body)
        self.assertEqual(
            self.api(
                "POST", "/privacy/consents", {"purpose": "ai_practice", "granted": True}
            )[0],
            201,
        )  # latest answer counts
        self.assertEqual(
            self.api(
                "POST", f"/companies/{cid}/persona-sessions", {"persona": "customer"}
            )[0],
            201,
        )
        self.assertEqual(
            self.api(
                "POST", "/privacy/consents", {"purpose": "Bad Purpose", "granted": True}
            )[0],
            422,
        )
        self.assertEqual(
            self.api("POST", "/privacy/consents", {"purpose": "x_y", "granted": "yes"})[
                0
            ],
            422,
        )
        self.assertEqual(
            self.api("GET", "/privacy/consents?user_id=" + self.h.w["admin"].user_id)[
                0
            ],
            403,
        )  # not someone else's
        self.assertEqual(
            self.api(
                "GET",
                "/privacy/consents?user_id=" + self.h.w["student"].user_id,
                None,
                "admin",
            )[0],
            200,
        )

    def test_withdrawn_activity_sync_stops_the_activity_signal(self):
        v, w = self.h.v, self.h.w
        prog = v.platform.create_programme(w["admin"], "G48", "Gov")
        unit = v.platform.create_unit(w["admin"], prog, "UG", "Unit")
        comp = v.competency.create_competency(w["admin"], unit, "C-G48", "Comp")
        ts = "2026-01-01T00:00:00+00:00"
        inst = w["admin"].institution_id
        try:
            v.db.insert(
                "integration_course_map",
                institution_id=inst,
                portal_unit_id="pu-g48",
                portal_unit_code="PU",
                programme_id=prog,
                lab_unit_id=unit,
                created_at=ts,
                updated_at=ts,
            )
            v.db.insert(
                "integration_student_map",
                institution_id=inst,
                portal_student_id="ps-g48",
                registration_number="R1",
                lab_user_id=w["student"].user_id,
                created_at=ts,
                updated_at=ts,
            )
        except Exception as e:
            self.fail(f"could not seed the mapping: {e}")
        count = lambda: v.db.one(
            "SELECT COUNT(*) c FROM integration_events WHERE event_type='activity.logged'"
        )["c"]
        n0 = count()
        v.competency.capture_evidence(
            w["student"], comp, "A", "text", "SCENARIO_ACTIVITY", "scenario:g/1"
        )
        self.assertEqual(count(), n0 + 1)
        self.api(
            "POST", "/privacy/consents", {"purpose": "activity_sync", "granted": False}
        )
        v.competency.capture_evidence(
            w["student"], comp, "B", "text", "SCENARIO_ACTIVITY", "scenario:g/2"
        )
        self.assertEqual(
            count(), n0 + 1
        )  # withdrawn: no new signal, evidence still captured
        self.api(
            "POST", "/privacy/consents", {"purpose": "activity_sync", "granted": True}
        )

    # ---- exports
    def test_export_flow(self):
        code, r = self.api("POST", "/privacy/exports", {"reason": "I want a copy"})
        self.assertEqual(code, 201, r)
        rid = r["id"]
        self.assertEqual(
            self.api("POST", f"/privacy/exports/{rid}/fulfil")[0], 409
        )  # not approved yet
        self.assertEqual(
            self.api("POST", f"/privacy/exports/{rid}/decision", {"approve": True})[0],
            403,
        )  # a student cannot approve
        self.assertEqual(
            self.api(
                "POST", f"/privacy/exports/{rid}/decision", {"approve": True}, "admin"
            )[0],
            200,
        )
        code, data = self.api("POST", f"/privacy/exports/{rid}/fulfil")
        self.assertEqual(code, 200, data)
        self.assertEqual(
            self.api("POST", f"/privacy/exports/{rid}/fulfil")[0], 409
        )  # one-shot
        self.assertEqual(
            self.api("POST", f"/privacy/exports/{rid}/fulfil", None, "admin")[0], 403
        )  # only the requester

    # ---- retention, secrets, scan, uploads
    def test_retention_secrets_scan_uploads(self):
        code, bad = self.api(
            "PUT", "/privacy/retention/not_a_subject", {"days": 30}, "admin"
        )
        self.assertEqual(code, 422, bad)
        self.assertEqual(
            self.api("PUT", "/privacy/retention/login_events", {"days": 30}, "admin")[0]
            in (200, 422),
            True,
        )
        self.assertEqual(
            self.api("POST", "/privacy/retention/apply", {}, "student")[0], 403
        )
        code, ap = self.api("POST", "/privacy/retention/apply", {}, "admin")
        self.assertEqual(code, 200, ap)
        code, sec = self.api(
            "POST",
            "/security/secrets",
            {
                "name": "SMTP_PASSWORD",
                "value": "correct-horse-battery",
                "rotate_every_days": 30,
            },
            "admin",
        )
        self.assertEqual(code, 201, sec)
        self.assertNotIn("correct-horse", str(sec))
        self.assertEqual(
            self.api(
                "POST",
                "/security/secrets",
                {"name": "SMTP_PASSWORD", "value": "another-secret-1"},
                "admin",
            )[0],
            409,
        )
        self.assertEqual(
            self.api(
                "POST", "/security/secrets", {"name": "X", "value": "short"}, "admin"
            )[0],
            422,
        )
        code, due = self.api(
            "GET",
            "/security/secrets/due?as_at=2099-01-01T00:00:00+00:00",
            None,
            "admin",
        )
        self.assertEqual(code, 200, due)
        self.assertIn("SMTP_PASSWORD", str(due))
        self.assertEqual(
            self.api("GET", "/security/secrets/due?as_at=not-a-date", None, "admin")[0],
            422,
        )
        self.assertEqual(
            self.api("GET", "/security/secrets/due?as_at=2099-01-01", None, "admin")[0],
            200,
        )  # no zone: taken as UTC
        self.assertEqual(
            self.api("POST", "/privacy/retention/apply", {"as_at": "garbage"}, "admin")[
                0
            ],
            422,
        )
        self.assertEqual(
            self.api("GET", "/security/secrets/due", None, "student")[0], 403
        )
        self.assertEqual(
            self.api("POST", "/security/suspicious-logins/scan", {}, "admin")[0], 200
        )
        self.assertEqual(
            self.api(
                "POST",
                "/security/suspicious-logins/scan",
                {"window_minutes": 0},
                "admin",
            )[0],
            422,
        )
        self.assertEqual(self.api("GET", "/security/uploads", None, "admin")[0], 200)
        self.assertEqual(self.api("GET", "/security/uploads", None, "student")[0], 403)

    # ---- backups
    def test_backups(self):
        os.environ.pop("VBL_BACKUP_DIR", None)
        self.assertEqual(
            self.api("POST", "/platform/backups", {}, "root")[0], 409
        )  # no folder configured: refuses, takes no path from HTTP
        d = tempfile.mkdtemp()
        os.environ["VBL_BACKUP_DIR"] = d
        try:
            code, b = self.api("POST", "/platform/backups", {}, "root")
            self.assertEqual(code, 201, b)
            self.assertEqual(self.api("POST", "/platform/backups", {}, "admin")[0], 403)
            code, lst = self.api("GET", "/platform/backups", None, "root")
            self.assertEqual(code, 200)
            self.assertGreaterEqual(len(lst["items"]), 1)
            bid = lst["items"][0]["id"]
            code, ver = self.api("POST", f"/platform/backups/{bid}/verify", {}, "root")
            self.assertEqual(code, 200, ver)
            self.assertEqual(
                self.api("POST", "/platform/backups/nope/verify", {}, "root")[0], 404
            )
        finally:
            os.environ.pop("VBL_BACKUP_DIR", None)

    # ---- AI governance
    def test_prompts_memory_evals(self):
        code, p = self.api(
            "POST",
            "/ai/prompts",
            {
                "key": "tutor",
                "body": "You help a student with {{topic}}.",
                "variables": ["topic"],
            },
            "admin",
        )
        self.assertEqual(code, 201, p)
        pid = p["id"]["id"] if isinstance(p["id"], dict) else p["id"]
        self.assertEqual(
            self.api("POST", f"/ai/prompts/{pid}/activate", {}, "admin")[0], 409
        )  # not approved
        self.assertEqual(
            self.api("POST", f"/ai/prompts/{pid}/approve", {}, "admin")[0], 403
        )  # the author cannot approve their own
        self.assertEqual(
            self.api("POST", f"/ai/prompts/{pid}/approve", {}, "trainer")[0]
            in (200, 403),
            True,
        )
        code, lst = self.api("GET", "/ai/prompts?key=tutor", None, "admin")
        self.assertEqual(code, 200, lst)
        self.assertEqual(
            self.api("POST", "/ai/prompts", {"key": "tutor", "body": "x"}, "student")[
                0
            ],
            403,
        )
        self.assertEqual(
            self.api("POST", "/ai/prompts", {"key": "bad key!", "body": "x"}, "admin")[
                0
            ],
            422,
        )
        self.assertEqual(
            self.api(
                "POST",
                "/ai/memory",
                {"scope": "nope", "subject_id": "s", "actor_key": "tutor", "fact": "x"},
                "admin",
            )[0],
            422,
        )
        code, run = self.api("POST", "/ai/evals/run", {}, "admin")
        self.assertEqual(code, 200, run)


if __name__ == "__main__":
    unittest.main()
