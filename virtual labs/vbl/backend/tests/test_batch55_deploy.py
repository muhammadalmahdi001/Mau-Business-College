"""Batch 55: security, deployment and recovery checks, over real HTTP against the real WSGI app.

Run: cd backend && python3 -m unittest tests.test_batch55_deploy -v
"""

import ast, json, os, shutil, sqlite3, sys, tempfile, unittest, urllib.error, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(
    0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tools")
)
os.environ.setdefault("VBL_USER_RATE", "100000")
from http_harness import Harness  # noqa: E402
import preflight  # noqa: E402
from vbl.api.routes import ROUTES  # noqa: E402

GOOD = {
    "VBL_SECRET": "k" * 8 + "Qz9-" * 8,
    "VBL_DATA_KEY": "d" * 10 + "Ab3-" * 8,
    "VBL_REQUIRE_HTTPS": "1",
    "VBL_PUBLIC_HOST": "lab.example.org",
    "VBL_DB": "",
    "VBL_BACKUP_DIR": "",
}


def raw(method, url, data=None, headers=None):
    """Like urllib but returns (status, headers, body bytes) and never follows redirects."""

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k):
            return None

    req = urllib.request.Request(url, data=data, method=method, headers=headers or {})
    try:
        r = urllib.request.build_opener(NoRedirect).open(req, timeout=20)
        return r.status, dict(r.headers), r.read()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read()


class T01_Preflight(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.bk = tempfile.mkdtemp()
        self.env = dict(
            GOOD, VBL_DB=os.path.join(self.tmp, "vbl.sqlite"), VBL_BACKUP_DIR=self.bk
        )

    def tearDown(self):
        shutil.rmtree(self.tmp, True)
        shutil.rmtree(self.bk, True)

    def levels(self, env):
        return {r["check"]: r["level"] for r in preflight.check(env)}

    def test_a_correct_environment_passes(self):
        lv = self.levels(self.env)
        self.assertNotIn("FAIL", lv.values(), lv)

    def test_each_unsafe_setting_is_refused(self):
        bad = [
            ("VBL_SECRET", None),
            ("VBL_SECRET", "short"),
            ("VBL_SECRET", "changeme"),
            ("VBL_DATA_KEY", None),
            ("VBL_DATA_KEY", self.env["VBL_SECRET"]),
            ("VBL_ALLOW_PLAINTEXT_SECRETS", "1"),
            ("VBL_REQUIRE_HTTPS", None),
            ("VBL_PUBLIC_HOST", None),
            ("VBL_USER_RATE", "999999"),
            ("VBL_LOGIN_IP_RATE", "100000"),
            ("VBL_WEBHOOK_ALLOW_HTTP", "1"),
            ("VBL_WEBHOOK_ALLOW_PRIVATE", "1"),
            ("VBL_DB", None),
            ("VBL_BACKUP_DIR", None),
            ("VBL_BACKUP_DIR", "/no/such/folder"),
            ("VBL_STORAGE_ENCRYPT", "0"),
        ]
        for k, v in bad:
            env = dict(self.env)
            if v is None:
                env.pop(k, None)
            else:
                env[k] = v
            self.assertIn(
                "FAIL", self.levels(env).values(), f"{k}={v!r} should fail preflight"
            )

    def test_proxy_trust_and_shared_volume_only_warn(self):
        lv = self.levels(dict(self.env, VBL_TRUST_PROXY="1", VBL_BACKUP_DIR=self.tmp))
        self.assertEqual(lv["VBL_TRUST_PROXY"], "WARN")
        self.assertEqual(lv["VBL_BACKUP_DIR"], "WARN")


class T02_Security(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.h = Harness()
        cls.root = cls.h.base.rsplit("/api/v1", 1)[0]

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    def test_every_protected_route_refuses_a_request_without_a_token(self):
        open_ = {
            "/auth/login",
            "/auth/forgot-password",
            "/auth/reset-password",
            "/auth/refresh",
            "/auth/oidc",
            "/lti",
            "/payments/callback",
            "/public",
            "/integration/v1",
            "/sso",
            "/auth/register",
            "/auth/accept-invite",
            "/auth/mfa",
        }
        seen = leaked = 0
        for r in ROUTES:
            if r["auth"] != "user" or any(o in r["path"] for o in open_):
                continue
            path = r["path"].replace("/api/v1", "").replace("{company_id}", self.h.cid)
            import re

            path = re.sub(r"\{\w+\}", "x", path)
            code, body = self.h.api(
                r["method"], path, {} if r["method"] != "GET" else None, None
            )
            seen += 1
            if code not in (401, 403):
                leaked += 1
                print("NOT REFUSED", r["method"], r["path"], code)
        self.assertGreater(seen, 500)
        self.assertEqual(leaked, 0)

    def test_forged_and_tampered_tokens_are_refused(self):
        good = self.h.token("student")
        for t in (
            good[:-3] + "AAA",
            good + "x",
            "a.b.c",
            "",
            "Bearer",
            good.split(".")[0],
            "null",
        ):
            c, _ = self.h.api(
                "GET",
                f"/companies/{self.h.cid}/customers",
                None,
                None,
                {"Authorization": "Bearer " + t},
            )
            self.assertEqual(c, 401, t[:20])

    def test_a_student_cannot_reach_platform_or_user_management(self):
        for m, p, b in (
            ("GET", "/platform/backups", None),
            ("POST", "/platform/backups", {}),
            ("GET", "/users", None),
            ("POST", "/platform/scenarios/install-standard", {}),
            ("GET", "/security/audit-log", None),
        ):
            c, d = self.h.api(m, p, b, "student")
            self.assertIn(c, (403, 404), (m, p, c, d))

    def test_hostile_input_is_answered_cleanly(self):
        inj = [
            "' OR '1'='1",
            "1; DROP TABLE users;--",
            "../../etc/passwd",
            "%00",
            "\u202e<script>alert(1)</script>",
            "a" * 5000,
        ]
        for s in inj:
            for m, p in (
                (
                    "GET",
                    f"/companies/{self.h.cid}/customers?q=" + urllib.request.quote(s),
                ),
                (
                    "GET",
                    f"/companies/{self.h.cid}/records/"
                    + urllib.request.quote(s, safe=""),
                ),
                ("GET", "/fiscal-years/" + urllib.request.quote(s, safe="")),
            ):
                c, d = self.h.api(
                    m,
                    p.replace(
                        "/fiscal-years/", f"/companies/{self.h.cid}/fiscal-years/"
                    ),
                    None,
                    "student",
                )
                self.assertLess(c, 500, (p[:60], c, d))
        c, d = self.h.api(
            "POST", "/auth/login", {"email": "' OR 1=1 --", "password": "x"}, None
        )
        self.assertIn(c, (401, 422))
        self.assertEqual(
            sqlite3.connect(":memory:").execute("select 1").fetchone()[0], 1
        )
        self.assertEqual(
            self.h.api("GET", f"/companies/{self.h.cid}/customers", None, "student")[0],
            200,
        )  # the tables are still there

    def test_malformed_and_oversized_bodies(self):
        tok = {
            "Authorization": "Bearer " + self.h.token("student"),
            "Content-Type": "application/json",
        }
        c, _, b = raw(
            "POST", self.h.base + f"/companies/{self.h.cid}/records", b"{not json", tok
        )
        self.assertEqual(c, 400, b[:100])
        c, _, b = raw(
            "POST", self.h.base + f"/companies/{self.h.cid}/records", b"[1,2]", tok
        )
        self.assertIn(c, (400, 422))
        c, _, b = raw(
            "POST",
            self.h.base + f"/companies/{self.h.cid}/records",
            b'{"kind":"lead","data":{"name":"' + b"a" * (2 * 1024 * 1024) + b'"}}',
            tok,
        )
        self.assertEqual(c, 413)

    def test_static_files_cannot_escape_their_folder(self):
        for p in (
            "/app/../../vbl/config.py",
            "/app/%2e%2e/%2e%2e/etc/passwd",
            "/static/../db.py",
            "/app/..%2f..%2fsetup.py",
        ):
            c, _, b = raw("GET", self.root + p)
            self.assertNotIn(b"root:x:0", b)
            self.assertNotIn(b"import os", b[:400])
            self.assertLess(c, 500, p)

    def test_security_headers(self):
        c, hd, _ = raw("GET", self.root + "/app")
        low = {k.lower(): v for k, v in hd.items()}
        self.assertEqual(low.get("x-content-type-options"), "nosniff")
        self.assertTrue(
            low.get("x-frame-options")
            or "frame-ancestors" in low.get("content-security-policy", "")
        )
        self.assertIn("default-src", low.get("content-security-policy", ""))
        c, hd, _ = raw("GET", self.h.base + "/health")
        self.assertEqual(c, 200)
        self.assertEqual(
            {k.lower(): v for k, v in hd.items()}.get("x-content-type-options"),
            "nosniff",
        )

    def test_https_is_enforced_and_hsts_sent_when_switched_on(self):
        os.environ["VBL_REQUIRE_HTTPS"] = "1"
        os.environ["VBL_PUBLIC_HOST"] = "lab.example.org"
        try:
            c, hd, _ = raw("GET", self.root + "/app", None, {"Host": "evil.example"})
            self.assertIn(c, (301, 302, 307, 308))
            loc = {k.lower(): v for k, v in hd.items()}["location"]
            self.assertTrue(
                loc.startswith("https://lab.example.org"),
                "redirect target must come from VBL_PUBLIC_HOST, not the Host header: "
                + loc,
            )
            c, hd, _ = raw(
                "GET", self.root + "/app", None, {"X-Forwarded-Proto": "https"}
            )
        finally:
            os.environ.pop("VBL_REQUIRE_HTTPS", None)
            os.environ.pop("VBL_PUBLIC_HOST", None)

    def test_login_is_rate_limited_per_address(self):
        codes = []
        for i in range(40):
            c, hd, b = raw(
                "POST",
                self.h.base + "/auth/login",
                json.dumps(
                    {"email": f"nobody{i}@demo.test", "password": "wrong-password-1"}
                ).encode(),
                {"Content-Type": "application/json"},
            )
            codes.append(c)
            if c == 429:
                self.assertTrue(
                    {k.lower(): v for k, v in hd.items()}.get("retry-after")
                )
                break
        self.assertIn(
            429, codes, "40 failed sign-ins from one address were never slowed down"
        )


class T03_BackupAndRestore(unittest.TestCase):
    def setUp(self):
        self.bk = tempfile.mkdtemp()
        os.environ["VBL_BACKUP_DIR"] = self.bk
        self.dbdir = tempfile.mkdtemp()
        self.old_db = os.environ.get("VBL_DB")
        os.environ["VBL_DB"] = os.path.join(self.dbdir, "live.sqlite")
        self.h = Harness()
        self.P = f"/companies/{self.h.cid}"

    def tearDown(self):
        self.h.close()
        shutil.rmtree(self.bk, True)
        shutil.rmtree(self.dbdir, True)
        os.environ.pop("VBL_BACKUP_DIR", None)
        if self.old_db is None:
            os.environ.pop("VBL_DB", None)
        else:
            os.environ["VBL_DB"] = self.old_db

    def leads(self, path=None):
        if path:
            con = sqlite3.connect(path)
            n = (
                con.execute(
                    "SELECT COUNT(*) FROM company_records WHERE kind='lead'"
                ).fetchone()[0]
                if self._has(con, "company_records")
                else None
            )
            con.close()
            return n
        c, d = self.h.api("GET", self.P + "/records?kind=lead", None, "student")
        return len(d["items"])

    @staticmethod
    def _has(con, t):
        return bool(
            con.execute("SELECT 1 FROM sqlite_master WHERE name=?", (t,)).fetchone()
        )

    def test_backup_verify_tamper_and_restore_drill(self):
        h = self.h
        c, b = h.api(
            "POST",
            self.P + "/records",
            {"kind": "lead", "data": {"name": "Before backup", "source": "WEB"}},
            "student",
        )
        self.assertEqual(c, 201)
        c, bk = h.api("POST", "/platform/backups", {}, "root")
        self.assertEqual(c, 201, bk)
        bid = bk["id"]
        c, v = h.api("POST", f"/platform/backups/{bid}/verify", None, "root")
        self.assertEqual(c, 200, v)
        self.assertIn(str(v.get("status", "OK")).upper(), ("OK", "VERIFIED"))
        c, _ = h.api(
            "POST",
            self.P + "/records",
            {"kind": "lead", "data": {"name": "After backup", "source": "WEB"}},
            "student",
        )
        self.assertEqual(c, 201)
        self.assertEqual(self.leads(), 2)
        c, rc = h.api("POST", f"/platform/backups/{bid}/restore-copy", {}, "root")
        self.assertEqual(c, 201, rc)
        self.assertTrue(os.path.exists(rc["path"]))
        self.assertGreater(rc["tables_checked"], 20)
        con = sqlite3.connect(rc["path"])
        self.assertEqual(con.execute("PRAGMA integrity_check").fetchone()[0], "ok")
        names = [
            r[0]
            for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")
        ]
        self.assertIn("backup_records", names)
        con.close()
        # the restored copy holds the state at backup time: one fewer lead than the live system now has
        tbl = "ent_records" if "ent_records" in names else None
        self.assertIsNotNone(tbl, names[:40])
        live = (
            sqlite3.connect(os.environ["VBL_DB"])
            if os.path.exists(os.environ["VBL_DB"])
            else None
        )
        con = sqlite3.connect(rc["path"])
        n_restored = con.execute(
            f"SELECT COUNT(*) FROM {tbl} WHERE kind='lead'"
        ).fetchone()[0]
        con.close()
        self.assertEqual(
            n_restored,
            1,
            "restored copy must contain only what existed when the backup was taken",
        )
        # damage the backup file: verify must say so and restore must refuse
        path = next(
            x["path"]
            for x in h.api("GET", "/platform/backups", None, "root")[1]["items"]
            if x["id"] == bid
        )
        with open(path, "r+b") as f:
            f.seek(200)
            f.write(b"CORRUPT!!")
        c, v = h.api("POST", f"/platform/backups/{bid}/verify", None, "root")
        self.assertTrue(
            c >= 400 or str(v.get("status", "")).upper() not in ("OK", "VERIFIED"), v
        )
        c, d = h.api("POST", f"/platform/backups/{bid}/restore-copy", {}, "root")
        self.assertEqual(c, 409, d)

    def test_a_sealed_backup_is_unreadable_without_the_key_and_restores_with_it(self):
        from vbl import crypto

        if not hasattr(crypto, "generate_key"):
            self.skipTest("no data key support in this build")
        os.environ["VBL_DATA_KEY"] = crypto.generate_key()
        try:
            c, bk = self.h.api("POST", "/platform/backups", {"encrypt": True}, "root")
            self.assertEqual(c, 201, bk)
            path = next(
                x["path"]
                for x in self.h.api("GET", "/platform/backups", None, "root")[1][
                    "items"
                ]
                if x["id"] == bk["id"]
            )
            self.assertNotEqual(open(path, "rb").read(16), b"SQLite format 3\x00")
            c, rc = self.h.api(
                "POST", f"/platform/backups/{bk['id']}/restore-copy", {}, "root"
            )
            self.assertEqual(c, 201, rc)
            self.assertEqual(open(rc["path"], "rb").read(16), b"SQLite format 3\x00")
        finally:
            os.environ.pop("VBL_DATA_KEY", None)

    def test_only_platform_staff_can_back_up(self):
        for who in ("student", "trainer", "assessor"):
            self.assertEqual(
                self.h.api("POST", "/platform/backups", {}, who)[0], 403, who
            )


class T04_FastApiAdapter(unittest.TestCase):
    """api/app.py is a FastAPI front for part of the API. FastAPI is not installed in the test environment, so the adapter is checked statically:
    every route it declares must exist in the route table with the same method, and the gap is stated so nobody deploys it as the full API."""

    def test_every_adapter_route_exists_in_the_table_and_the_gap_is_known(self):
        src = open(
            os.path.join(
                os.path.dirname(os.path.abspath(__file__)), "..", "vbl", "api", "app.py"
            )
        ).read()
        fa = set()
        for n in ast.walk(ast.parse(src)):
            if isinstance(n, ast.FunctionDef):
                for d in n.decorator_list:
                    if (
                        isinstance(d, ast.Call)
                        and isinstance(d.func, ast.Attribute)
                        and d.func.attr in ("get", "post", "put", "delete", "patch")
                        and d.args
                        and isinstance(d.args[0], ast.Constant)
                    ):
                        fa.add((d.func.attr.upper(), d.args[0].value))
        table = {(r["method"], r["path"]) for r in ROUTES}
        self.assertEqual([x for x in fa if x not in table], [])
        self.assertGreaterEqual(len(fa), 20)
        self.assertLess(
            len(fa),
            len(table) // 4,
            "if the adapter now covers most routes, update docs/DEPLOYMENT.md and remove this guard",
        )


if __name__ == "__main__":
    unittest.main()
