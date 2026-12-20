"""Shared fixture for the AGT tests: app + users in every role + a scripted model double.

``self.script([...])`` makes the model answer with the given decisions in order (dicts are JSON-encoded; strings are returned verbatim) and records every prompt it receives in ``self.seen``.
Running out of script raises, so a test fails loudly if the engine asks the model more often than expected.
"""
from __future__ import annotations

import json
import unittest

from silas.api.app import create_wsgi
from tests.fixtures.stub_servers import StubServer
from tests.fixtures.web_site import WebSite
from tests.helpers import add_chat_stack, make_app, make_user
from tests.test_api import Client


def tool(name, **inp):
    return {"thought": f"use {name}", "action": {"tool": name, "input": inp}, "final": None}


def final(answer, thought="done"):
    return {"thought": thought, "action": None, "final": answer}


class AgtBase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.models = StubServer().__enter__()
        cls.site = WebSite().__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.models.__exit__()
        cls.site.__exit__()

    def setUp(self):
        from tests.fixtures.stub_servers import default_responder
        self.models.state.responder = default_responder
        self.models.state.fail_next = 0
        self.site.state.requests.clear()
        self.app = make_app()
        self.app.start()
        add_chat_stack(self.app, self.models.url)
        self.wsgi = create_wsgi(self.app)
        self.users = {r: make_user(self.app, r, r + "1") for r in ("student", "trainer", "staff", "registrar", "admin")}
        self.users["staff2"] = make_user(self.app, "staff", "staff2")
        self.c = {r: Client(self.wsgi, self.app.tokens.issue(p)) for r, p in self.users.items()}
        self.t = self.app.settings.default_tenant
        for k, v in (("agt.retry_backoff_s", 0.0), ("web.allow_private_hosts", ["127.0.0.1", "localhost"]), ("web.host_min_interval_s", 0.0), ("web.domain_trust", {"127.0.0.1": 0.8})):
            self.app.config.set(k, v, tenant_id=self.t, actor="test")
        self.seen: list[list[dict]] = []
        self.sys = self.app.agt
        self._script: list = []

    def tearDown(self):
        self.app.stop()

    # -- model script
    def script(self, items):
        self._script = list(items)
        self.seen.clear()

        def responder(messages, model=""):
            self.seen.append([{"role": m["role"], "content": m["content"]} for m in messages])
            if not self._script:
                raise AssertionError("the engine asked the model more often than the test scripted")
            nxt = self._script.pop(0)
            if callable(nxt):
                nxt = nxt(messages)
            return nxt if isinstance(nxt, str) else json.dumps(nxt)
        self.models.state.responder = responder

    def prompt_text(self, i=-1) -> str:
        return "\n".join(m["content"] for m in self.seen[i])

    # -- helpers
    def data(self, r, status=200):
        self.assertEqual(r["status"], status, r["json"])
        return r["json"]["data"]

    def make_agent(self, who="staff", name="Helper Agent", tools=None, activate=True, **cfg):
        config = {"system_prompt": "You are a careful assistant for MAU BUSINESS COLLEGE staff and students.", "allowed_tools": tools if tools is not None else ["calc.evaluate", "datetime.now"], **cfg}
        r = self.c[who].post("/agt/agents", {"name": name, "description": "test agent", "config": config, "activate": activate})
        return self.data(r, 201)

    def run_agent(self, who, agent, goal="Work out 6 times 7 for me", status=200, **extra):
        r = self.c[who].post(f"/agt/agents/{agent}/run", {"goal": goal, **extra})
        return self.data(r, status) if status in (200, 201) else r

    def p(self, who):
        return self.users[who]
