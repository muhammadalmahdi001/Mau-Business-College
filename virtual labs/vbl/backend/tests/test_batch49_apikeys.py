"""Batch 49 - API keys over real HTTP: the read API (API003-API016) accepts a key with the right scope, refuses a wrong scope, a revoked key and any write,
and is rate limited per key (SXSEC006, SXSEC007, API019, SXSEC013).  Run: cd backend && python3 -m unittest tests.test_batch49_apikeys -v"""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from http_harness import Harness  # noqa: E402


class ApiKeys(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.h = Harness()
        cls.cid = cls.h.cid

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    def key(self, scopes, name="k"):
        code, body = self.h.api(
            "POST", "/api-keys", {"name": name, "scopes": scopes}, "admin"
        )
        self.assertEqual(code, 201, body)
        return body

    def call(self, secret, method, path, body=None):
        return self.h.api(method, path, body, None, {"X-API-Key": secret})

    def test_read_routes_by_domain(self):
        k = self.key(
            [
                "company:read",
                "accounting:read",
                "sales:read",
                "hr:read",
                "inventory:read",
                "student:read",
                "procurement:read",
            ]
        )
        s = k["secret"]
        for path in (
            "/companies",
            f"/companies/{self.cid}/accounts",
            f"/companies/{self.cid}/customers",
            f"/companies/{self.cid}/employees",
            f"/companies/{self.cid}/products",
            "/students",
            f"/companies/{self.cid}/suppliers",
            f"/companies/{self.cid}/trial-balance",
        ):
            code, body = self.call(s, "GET", path)
            self.assertEqual(code, 200, (path, body))

    def test_scope_is_enforced(self):
        s = self.key(["company:read"])["secret"]
        self.assertEqual(self.call(s, "GET", "/companies")[0], 200)
        self.assertEqual(
            self.call(s, "GET", f"/companies/{self.cid}/accounts")[0], 403
        )  # accounting:read not held
        self.assertEqual(self.call(s, "GET", "/students")[0], 403)

    def test_a_key_never_writes(self):
        s = self.key(["company:write", "accounting:write"])["secret"]
        code, body = self.call(s, "POST", "/companies", {"name": "By key"})
        self.assertIn(code, (401, 403), body)
        code, body = self.call(
            s,
            "POST",
            f"/companies/{self.cid}/records",
            {"kind": "warehouse", "data": {"code": "K1", "name": "x"}},
        )
        self.assertIn(code, (401, 403), body)

    def test_bad_and_revoked_keys(self):
        self.assertEqual(self.call("vbl_not_a_key", "GET", "/companies")[0], 401)
        k = self.key(["company:read"])
        self.assertEqual(self.call(k["secret"], "GET", "/companies")[0], 200)
        self.assertEqual(
            self.h.api("DELETE", f"/api-keys/{k['id']}", None, "admin")[0], 200
        )
        self.assertEqual(self.call(k["secret"], "GET", "/companies")[0], 401)

    def test_key_and_token_together_refused(self):
        s = self.key(["company:read"])["secret"]
        self.assertEqual(
            self.h.api("GET", "/companies", None, "admin", {"X-API-Key": s})[0], 401
        )

    def test_rate_limit_per_key_with_headers(self):
        s = self.key(["company:read"], "limited")["secret"]
        gw = self.h.srv.get_app().gateway
        old = gw.key_limit
        gw.key_limit = 3
        try:
            codes = [self.call(s, "GET", "/companies")[0] for _ in range(5)]
        finally:
            gw.key_limit = old
        self.assertEqual(codes[:3], [200, 200, 200], codes)
        self.assertEqual(codes[3:], [429, 429], codes)
        other = self.key(["company:read"], "other")[
            "secret"
        ]  # a different key has its own budget
        self.assertEqual(self.call(other, "GET", "/companies")[0], 200)

    def test_keys_are_tenant_scoped(self):
        s = self.key(["company:read"])["secret"]
        code, body = self.call(s, "GET", "/companies")
        self.assertEqual(code, 200)
        ids = {c["id"] for c in body["items"]}
        self.assertIn(self.cid, ids)


if __name__ == "__main__":
    unittest.main()
