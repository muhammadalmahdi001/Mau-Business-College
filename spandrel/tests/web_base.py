"""Shared fixture for the WEB tests: an app with users in every role, the local test site and a registered SearXNG-style provider."""
from __future__ import annotations

import unittest

from silas.api.app import create_wsgi
from tests.fixtures.stub_servers import StubServer
from tests.fixtures.web_site import WebSite
from tests.helpers import add_chat_stack, make_app, make_user
from tests.test_api import Client


class WebBase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.site = WebSite().__enter__()
        cls.models = StubServer().__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.site.__exit__()
        cls.models.__exit__()

    def setUp(self):
        s = self.site.state
        s.requests.clear()
        s.flaky_left = s.counter = s.search_fail = s.api_fail = 0
        s.search_results = None
        self.app = make_app()
        self.app.start()
        self.wsgi = create_wsgi(self.app)
        self.users = {r: make_user(self.app, r, r + "1") for r in ("student", "trainer", "staff", "registrar", "admin")}
        self.c = {r: Client(self.wsgi, self.app.tokens.issue(p)) for r, p in self.users.items()}
        t = self.app.settings.default_tenant
        for k, v in (("web.allow_private_hosts", ["127.0.0.1", "localhost"]), ("web.host_min_interval_s", 0.0)):
            self.app.config.set(k, v, tenant_id=t, actor="test")
        self.p = self.users["student"]
        self.admin = self.users["admin"]
        self.srv = self.models
        from tests.fixtures.stub_servers import default_responder
        self.models.state.responder = default_responder
        self.models.state.fail_next = 0

    def tearDown(self):
        self.app.stop()

    def add_searx(self, name="searx", **kw):
        r = self.c["admin"].post("/web/providers", {"name": name, "kind": "searxng", "base_url": self.site.url, **kw})
        self.assertEqual(r["status"], 201, r["json"])
        return r["json"]["data"]

    def data(self, r, status=200):
        self.assertEqual(r["status"], status, r["json"])
        return r["json"]["data"]

    def trust_local_site(self, score=0.8):
        self.app.config.set("web.domain_trust", {"127.0.0.1": score}, tenant_id=self.app.settings.default_tenant, actor="test")

    def add_model(self):
        return add_chat_stack(self.app, self.models.url)

    def allow_risky_fetch(self):
        self.app.config.set("web.fetch_high_risk_urls", True, tenant_id=self.app.settings.default_tenant, actor="test")
