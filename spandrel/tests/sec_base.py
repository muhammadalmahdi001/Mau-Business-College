"""Fixture for SEC and INTG tests: an app with a user in every role, an HTTP client per role, and a helper that unwraps the response envelope."""
from __future__ import annotations

import unittest

from silas.api.app import create_wsgi
from tests.helpers import make_app, make_user
from tests.test_api import Client


class SecBase(unittest.TestCase):
    def setUp(self):
        self.app = make_app()
        self.app.start()
        self.t = self.app.settings.default_tenant
        self.users = {r: make_user(self.app, r, r + "1") for r in ("student", "trainer", "staff", "registrar", "admin")}
        self.users["student2"] = make_user(self.app, "student", "student2")
        self.users["admin2"] = make_user(self.app, "admin", "admin2")
        self.sec = self.app.sec
        self.wsgi = create_wsgi(self.app)
        self.c = {r: Client(self.wsgi, self.app.tokens.issue(p)) for r, p in self.users.items()}

    def tearDown(self):
        self.app.stop()

    def ok(self, resp, status=200):
        self.assertEqual(resp["status"], status, resp["json"])
        return resp["json"]["data"] if resp["json"] else resp["raw"]
