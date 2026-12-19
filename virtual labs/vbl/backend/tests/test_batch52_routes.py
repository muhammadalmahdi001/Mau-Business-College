"""Batch 52 - sealed database file (SXSEC008) and the new routes over real HTTP."""

import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from http_harness import Harness  # noqa: E402
from vbl import crypto  # noqa: E402
from vbl.db import Database  # noqa: E402
from test_batch52_services import invoice  # noqa: E402


class Sealed(unittest.TestCase):
    def test_file_is_encrypted_reopens_and_refuses_without_key(self):
        old = os.environ.get("VBL_DATA_KEY")
        os.environ["VBL_DATA_KEY"] = crypto.generate_key()
        try:
            with tempfile.TemporaryDirectory() as d:
                p = os.path.join(d, "vbl.db")
                db = Database(p, sealed=True)
                db.run(
                    "INSERT INTO institutions(id,code,name,created_at) VALUES('i1','C1','Secret College Name','2026-01-01')"
                ) if db.one(
                    "SELECT 1 x FROM sqlite_master WHERE name='institutions'"
                ) else None
                self.assertTrue(db.sealed_save())
                self.assertFalse(db.sealed_save())  # nothing changed, nothing rewritten
                raw = open(p + ".sealed", "rb").read()
                self.assertFalse(raw.startswith(b"SQLite format 3"))
                self.assertNotIn(b"Secret College Name", raw)
                self.assertFalse(os.path.exists(p))  # no plaintext database file at all
                self.assertEqual(oct(os.stat(p + ".sealed").st_mode & 0o777), "0o600")
                db.close()
                again = Database(p, sealed=True)
                self.assertEqual(
                    again.one("SELECT name FROM institutions WHERE id='i1'")["name"],
                    "Secret College Name",
                )
                self.assertTrue(again.sealed_status()["sealed"])
                again.close()
                os.environ["VBL_DATA_KEY"] = (
                    crypto.generate_key()
                )  # a different key cannot open it
                with self.assertRaises(Exception):
                    Database(p, sealed=True)
                open(p + ".sealed", "wb").write(b"SQLite format 3\x00 plain")
                with self.assertRaises(RuntimeError):
                    Database(p, sealed=True)
        finally:
            if old is None:
                os.environ.pop("VBL_DATA_KEY", None)
            else:
                os.environ["VBL_DATA_KEY"] = old


class Routes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        os.environ["VBL_WEBHOOK_ALLOW_HTTP"] = "1"
        os.environ["VBL_WEBHOOK_ALLOW_PRIVATE"] = "1"
        cls.h = Harness()

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    def test_connections_are_admin_only_and_secrets_hidden(self):
        h = self.h
        code, _ = h.api(
            "PUT",
            "/connectors/MODEL",
            {"config": {"provider": "openai"}, "secrets": {"api_key": "sk-zzz"}},
            "student",
        )
        self.assertEqual(code, 403)
        code, b = h.api(
            "PUT",
            "/connectors/MODEL",
            {
                "config": {"provider": "openai", "model": "m"},
                "secrets": {"api_key": "sk-zzz"},
            },
            "admin",
        )
        self.assertEqual(code, 200)
        code, b = h.api("GET", "/connectors", None, "admin")
        self.assertNotIn("sk-zzz", str(b))
        self.assertEqual(
            h.api("PUT", "/connectors/NOPE", {"config": {}}, "admin")[0], 422
        )
        self.assertEqual(h.api("DELETE", "/connectors/MODEL", None, "admin")[0], 200)

    def test_payment_over_http_with_public_callback_and_idempotency(self):
        h = self.h
        inv = invoice({"v": h.v, "student": h.w["student"], "cid": h.cid})
        body = {
            "invoice_id": inv,
            "phone": "0712345678",
            "idempotency_key": "http-idem-0001",
        }
        code, r = h.api("POST", f"/companies/{h.cid}/payments", body, "student")
        self.assertEqual((code, r["status"]), (201, "PENDING"))
        code, r2 = h.api("POST", f"/companies/{h.cid}/payments", body, "student")
        self.assertEqual(r2["id"], r["id"])
        self.assertEqual(h.api("GET", f"/payments/{r['id']}", None, "trainer")[0], 200)
        code, done = h.api("POST", f"/payments/{r['id']}/sandbox-answer", {}, "student")
        self.assertEqual((code, done["status"]), (200, "SUCCESS"))
        code, _ = h.api(
            "POST", "/payments/callback/NOINST/whatever", {"Body": {}}, None
        )  # public route: refused by the token check, not by missing sign-in
        self.assertIn(code, (403, 404))

    def test_fines_references_and_lti_form_post(self):
        h = self.h
        self.assertEqual(
            h.api(
                "PUT",
                "/library/fine-policy",
                {"per_day_minor": 50, "cap_minor": 500},
                "trainer",
            )[0],
            403,
        )
        code, p = h.api(
            "PUT",
            "/library/fine-policy",
            {"per_day_minor": 50, "cap_minor": 500, "grace_days": 1},
            "admin",
        )
        self.assertEqual((code, p["per_day_minor"]), (200, 50))
        code, cov = h.api("GET", "/curriculum/references/coverage", None, "admin")
        self.assertEqual(code, 200)
        self.assertIn("mappings", cov)
        code, e = h.api("GET", "/library/isbn/9780306406157", None, "trainer")
        self.assertEqual(
            code, 409
        )  # no ISBN connection set up: a clear refusal, not a crash
        # LTI login initiation accepts an LMS form post and refuses an unconfigured platform
        import urllib.request, urllib.parse

        code_inst = h.v.db.one("SELECT code FROM institutions WHERE id=?", (h.inst,))[
            "code"
        ]
        req = urllib.request.Request(
            h.base + f"/lti/{code_inst}/login",
            data=urllib.parse.urlencode(
                {"iss": "x", "login_hint": "h", "target_link_uri": "https://a"}
            ).encode(),
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            method="POST",
        )
        try:
            urllib.request.urlopen(req)
            status = 200
        except urllib.error.HTTPError as ex:
            status = ex.code
        self.assertEqual(status, 409)

    def test_oidc_start_is_public_and_clear_when_unset(self):
        code_inst = self.h.v.db.one(
            "SELECT code FROM institutions WHERE id=?", (self.h.inst,)
        )["code"]
        code, _ = self.h.api(
            "POST", "/auth/oidc/start", {"institution_code": code_inst}, None
        )
        self.assertEqual(code, 409)


if __name__ == "__main__":
    unittest.main()
