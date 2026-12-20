"""Shared fixture for the ADM tests: an app with people in every role, a stub-backed model provider, and real rows (model calls, usage, conversations, feedback) written through the same tables
the platform uses, so dashboards are tested against data and not against empty tables."""
from __future__ import annotations

import time
import unittest

from silas.api.app import create_wsgi
from tests.fixtures.stub_servers import StubServer
from tests.helpers import add_chat_stack, make_app, make_user
from tests.test_api import Client

DAY = 86400


class AdmBase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.stub = StubServer().__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.stub.__exit__(None, None, None)

    def setUp(self):
        self.app = make_app()
        self.app.start()
        self.t = self.app.settings.default_tenant
        self.u = {r: make_user(self.app, r, r + "1", name=r.title() + " One") for r in ("student", "trainer", "staff", "registrar", "admin")}
        self.u["admin2"] = make_user(self.app, "admin", "admin2", name="Admin Two")
        self.prov, self.chat, self.emb = add_chat_stack(self.app, self.stub.url)
        self.wsgi = create_wsgi(self.app)
        self.c = {r: Client(self.wsgi, self.app.tokens.issue(p)) for r, p in self.u.items()}
        self.h = self.app.adm
        self.stub.state.responder = lambda messages, model="": "144"

    def tearDown(self):
        self.app.stop()

    # ------------------------------------------------------------------ helpers
    def ok(self, resp, status=200):
        self.assertEqual(resp["status"], status, resp["raw"][:300])
        return resp["json"]["data"] if resp["json"] and "data" in resp["json"] else resp["json"]

    def call(self, user, tokens_out=50, latency=500.0, ok=1, error=None, cost=0.01, task="chat", age=0.0, model=None):
        self.app.db.insert("model_calls", {"tenant_id": self.t, "user_id": self.u[user].user_id, "model_id": model or self.chat["id"], "provider_id": self.prov["id"], "task": task, "tokens_in": 100, "tokens_out": tokens_out,
                                           "latency_ms": latency, "ttft_ms": latency / 5, "cost": cost, "ok": ok, "error": error, "created_at": time.time() - age})

    def meter(self, user, metric="chat.message", n=1, age=0.0):
        for _ in range(n):
            self.app.db.insert("usage_meter", {"tenant_id": self.t, "user_id": self.u[user].user_id, "metric": metric, "quantity": 1, "created_at": time.time() - age})

    def conversation(self, user, messages=("hello", "an answer")):
        import uuid
        cid = "cnv_" + uuid.uuid4().hex[:16]
        t = time.time()
        self.app.db.insert("conversations", {"id": cid, "tenant_id": self.t, "user_id": self.u[user].user_id, "title": "t", "created_at": t, "updated_at": t})
        ids = []
        for i, text in enumerate(messages, 1):
            mid = "msg_" + uuid.uuid4().hex[:16]
            self.app.db.insert("messages", {"id": mid, "conversation_id": cid, "seq": i, "role": "user" if i % 2 else "assistant", "content": text, "model": "stub-chat", "created_at": t + i})
            ids.append(mid)
        return cid, ids

    def feedback(self, user, message_id, rating, tags=(), comment=None):
        import json
        import uuid
        fid = "fbk_" + uuid.uuid4().hex[:12]
        self.app.db.insert("message_feedback", {"id": fid, "message_id": message_id, "user_id": self.u[user].user_id, "rating": rating, "tags": json.dumps(list(tags)), "comment": comment, "created_at": time.time()})
        return fid
