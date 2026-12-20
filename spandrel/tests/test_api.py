"""HTTP API (all four microservices) - exercised through the WSGI callable, plus a live multi-process-style topology test
(each service on its own port behind the gateway proxy)."""
import base64
import io
import json
import threading
import time
import unittest
import urllib.request
import uuid
from urllib.error import HTTPError

from silas.api.app import SERVICE_PREFIXES, build_router, create_wsgi
from silas.core.security import sign_hs256
from silas.services.runner import GatewayProxy, ServiceHost, serve
from tests.fixtures.office import EXAM_DOCX, FEES_DOCX
from tests.fixtures.stub_servers import StubServer
from tests.helpers import add_chat_stack, make_app, make_user


class Client:
    def __init__(self, wsgi, token=None):
        self.wsgi, self.token = wsgi, token

    def call(self, method, path, body=None, headers=None, raw=None, ctype=None, query=""):
        data = raw if raw is not None else (json.dumps(body).encode() if body is not None else b"")
        env = {"REQUEST_METHOD": method, "PATH_INFO": "/api/v1" + path, "QUERY_STRING": query, "wsgi.input": io.BytesIO(data), "CONTENT_LENGTH": str(len(data)),
               "CONTENT_TYPE": ctype or ("application/json" if body is not None else ""), "REMOTE_ADDR": "10.0.0.1"}
        if self.token:
            env["HTTP_AUTHORIZATION"] = "Bearer " + self.token
        for k, v in (headers or {}).items():
            env["HTTP_" + k.upper().replace("-", "_")] = v
        out = {}
        def sr(status, hdrs):
            out["status"], out["headers"] = int(status.split()[0]), dict(hdrs)
        chunks = self.wsgi(env, sr)
        payload = b"".join(chunks)
        out["raw"] = payload
        try:
            out["json"] = json.loads(payload)
        except ValueError:
            out["json"] = None
        return out

    get = lambda s, p, **kw: s.call("GET", p, **kw)
    post = lambda s, p, b=None, **kw: s.call("POST", p, b if b is not None else {}, **kw)
    put = lambda s, p, b=None, **kw: s.call("PUT", p, b if b is not None else {}, **kw)
    delete = lambda s, p, **kw: s.call("DELETE", p, **kw)


def multipart(fields: dict, file_field: str, filename: str, data: bytes):
    b = "----silasboundary" + uuid.uuid4().hex
    parts = []
    for k, v in fields.items():
        parts.append(f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
    parts.append(f'--{b}\r\nContent-Disposition: form-data; name="{file_field}"; filename="{filename}"\r\nContent-Type: application/octet-stream\r\n\r\n'.encode() + data + b"\r\n")
    parts.append(f"--{b}--\r\n".encode())
    return b"".join(parts), f"multipart/form-data; boundary={b}"


class ApiBase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = StubServer().__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.srv.__exit__()

    def setUp(self):
        self.srv.state.fail_next = 0
        self.app = make_app()
        self.app.start()
        self.wsgi = create_wsgi(self.app, cors=["https://portal.mau.ac.ke"])
        self.users = {r: make_user(self.app, r, r + "1") for r in ("student", "trainer", "staff", "registrar", "admin")}
        self.c = {r: Client(self.wsgi, self.app.tokens.issue(p)) for r, p in self.users.items()}
        self.anon = Client(self.wsgi)
        add_chat_stack(self.app, self.srv.url)

    def tearDown(self):
        self.app.stop()

    def seed_knowledge(self):
        src = self.c["staff"].post("/knowledge/sources", {"name": "Policies", "trust": 0.9})["json"]["data"]["id"]
        for name, data, title in (("fees.docx", FEES_DOCX(), "Fees Policy"), ("exams.docx", EXAM_DOCX(), "Examination Regulations")):
            body, ct = multipart({"source_id": src, "title": title}, "file", name, data)
            r = self.c["staff"].call("POST", "/knowledge/documents", raw=body, ctype=ct)
            self.assertEqual(r["status"], 201, r["json"])
            did = r["json"]["data"]["document_id"]
            apr = self.c["staff"].post(f"/knowledge/documents/{did}/approval")["json"]["data"]["id"]
            self.assertEqual(self.c["registrar"].post(f"/knowledge/approvals/{apr}", {"approve": True})["status"], 200)
        return src


class AuthAndPlatform(ApiBase):
    def test_health_is_public_and_auth_is_enforced_everywhere(self):
        self.assertEqual(self.anon.get("/health/live")["status"], 200)
        r = self.anon.get("/health/ready"); self.assertEqual((r["status"], r["json"]["status"]), (200, "ready"))
        for method, path in (("GET", "/me"), ("POST", "/chat/messages"), ("GET", "/knowledge/documents"), ("GET", "/models/available"), ("GET", "/admin/audit")):
            r = self.anon.call(method, path, {} if method == "POST" else None)
            self.assertEqual(r["status"], 401, (method, path)); self.assertIn("WWW-Authenticate", r["headers"])
        self.assertEqual(Client(self.wsgi, "garbage.token.here").get("/me")["status"], 401)
        self.assertEqual(Client(self.wsgi, self.app.tokens.issue(self.users["student"], ttl_s=-500)).get("/me")["status"], 401)

    def test_every_route_requires_auth_except_the_declared_public_ones(self):
        public = {r["path"] for r in build_router().table() if not r["auth"]}
        self.assertEqual(public, {"/health/live", "/health/ready", "/auth/portal", "/sec/token", "/intg/sso/login", "/intg/webhooks/<connector>"})

    def test_unknown_route_405_cors_and_security_headers(self):
        self.assertEqual(self.c["student"].get("/nope")["status"], 404)
        r = self.c["student"].call("DELETE", "/me"); self.assertEqual(r["status"], 405); self.assertIn("GET", r["headers"]["Allow"])
        r = self.anon.get("/health/live", headers={"Origin": "https://portal.mau.ac.ke"})
        self.assertEqual(r["headers"]["Access-Control-Allow-Origin"], "https://portal.mau.ac.ke"); self.assertEqual(r["headers"]["X-Content-Type-Options"], "nosniff")
        r = self.anon.get("/health/live", headers={"Origin": "https://evil.example"}); self.assertNotIn("Access-Control-Allow-Origin", r["headers"])
        self.assertEqual(self.anon.call("OPTIONS", "/chat/messages")["status"], 204)

    def test_portal_sso_login_flow_and_bearer_use(self):
        from silas.core.config import Settings
        from silas.core.lifecycle import SilasApp
        import tempfile
        app = SilasApp.create(Settings(database_url="sqlite:///:memory:", secret_key="k" * 40, portal_sso_secret="portal-secret-123456", document_dir=tempfile.mkdtemp(), backup_dir=tempfile.mkdtemp()))
        w = create_wsgi(app); anon = Client(w)
        good = sign_hs256({"iss": "mau-portal", "aud": "silas", "sub": "STU-77", "role": "student", "name": "Zawadi", "exp": time.time() + 60}, b"portal-secret-123456")
        r = anon.post("/auth/portal", {"assertion": good}); self.assertEqual(r["status"], 200, r["json"])
        tok = r["json"]["data"]["token"]
        me = Client(w, tok).get("/me")["json"]["data"]; self.assertEqual((me["role"], me["name"]), ("student", "Zawadi")); self.assertIn("chat.use", me["permissions"]); self.assertNotIn("platform.admin", me["permissions"])
        r = anon.get("/me", headers={"X-MAU-Portal-Assertion": good}); self.assertEqual(r["status"], 200)           # header-based SSO for portal-embedded widget
        bad = sign_hs256({"iss": "mau-portal", "aud": "silas", "sub": "X", "role": "student", "exp": time.time() + 60}, b"wrong-secret-xxxxxxxxx")
        self.assertEqual(anon.post("/auth/portal", {"assertion": bad})["status"], 401)
        self.assertEqual(anon.post("/auth/portal", {})["status"], 422)
        no_sso = self.anon.post("/auth/portal", {"assertion": "x"}); self.assertEqual(no_sso["status"], 422)

    def test_admin_endpoints_are_role_protected(self):
        for path in ("/admin/audit", "/admin/diagnostics", "/admin/config", "/models/providers", "/knowledge/backups"):
            self.assertEqual(self.c["student"].get(path)["status"], 403, path)
        for path in ("/admin/audit", "/admin/diagnostics", "/admin/services", "/admin/jobs", "/admin/scheduler", "/admin/health", "/admin/lifecycle", "/admin/routes", "/admin/events"):
            self.assertEqual(self.c["admin"].get(path)["status"], 200, path)
        self.assertEqual(self.c["staff"].get("/admin/audit")["status"], 403)

    def test_config_api_versioning_secret_refusal_and_audit(self):
        a = self.c["admin"]
        self.assertEqual(a.put("/admin/config/chat.context_budget", {"value": 2000, "reason": "tune"})["status"], 200)
        self.assertEqual(a.put("/admin/config/chat.context_budget", {"value": 2500})["json"]["data"]["version"], 2)
        h = a.get("/admin/config/chat.context_budget/history")["json"]["data"]; self.assertEqual([x["value"] for x in h], [2500, 2000])
        self.assertEqual(a.post("/admin/config/chat.context_budget/rollback", {"version": 1})["status"], 200)
        self.assertEqual(self.app.config.get("chat.context_budget"), 2000)
        r = a.put("/admin/config/provider.api_key", {"value": "sk-leak"}); self.assertEqual(r["status"], 422)
        self.assertEqual(a.put("/admin/config/x", {})["status"], 422)
        acts = [x["action"] for x in a.get("/admin/audit")["json"]["data"]]; self.assertIn("config.rollback", acts)
        self.assertTrue(a.get("/admin/audit/verify")["json"]["data"]["ok"])

    def test_features_maintenance_and_preferences(self):
        self.assertEqual(self.c["admin"].put("/admin/features/chat.streaming", {"enabled": False})["status"], 200)
        self.assertFalse(self.c["student"].get("/features")["json"]["data"]["chat.streaming"])
        r = self.c["student"].post("/chat/stream", {"message": "hello"}); self.assertEqual(r["status"], 503); self.assertEqual(r["json"]["error"]["code"], "feature_disabled")
        self.c["admin"].put("/admin/features/chat.streaming", {"enabled": True})
        self.assertEqual(self.c["admin"].put("/admin/maintenance", {"message": "Upgrading"})["status"], 200)
        r = self.c["student"].post("/chat/messages", {"message": "hi"}); self.assertEqual((r["status"], r["json"]["error"]["code"]), (503, "maintenance_mode"))
        self.assertTrue(self.c["student"].get("/admin/maintenance")["json"]["data"]["active"])          # status endpoint stays reachable
        self.assertEqual(self.c["admin"].get("/me")["status"], 200)
        self.c["admin"].delete("/admin/maintenance"); self.assertEqual(self.c["student"].get("/me")["status"], 200)
        self.assertEqual(self.c["student"].put("/me/preferences", {"preferences": {"tone": "formal", "evil": 1}})["json"]["data"], {"tone": "formal"})
        self.assertEqual(self.c["student"].put("/me/preferences", {"preferences": {"tone": "rude"}})["status"], 422)

    def test_sessions_scheduler_exceptions_usage_endpoints(self):
        s = self.c["student"].post("/sessions", {"channel": "portal"})["json"]["data"]
        self.assertEqual(self.c["student"].get("/sessions")["json"]["data"][0]["id"], s["id"])
        self.assertEqual(self.c["trainer"].call("DELETE", f"/sessions/{s['id']}")["status"], 404)
        self.assertEqual(self.c["student"].delete(f"/sessions/{s['id']}")["status"], 200)
        self.assertEqual(self.c["student"].post("/sessions", {"channel": "fax"})["status"], 422)
        self.assertTrue(self.c["admin"].get("/admin/scheduler")["json"]["data"])
        self.assertEqual(self.c["admin"].put("/admin/scheduler/platform.cleanup", {"enabled": False})["status"], 200)
        self.assertEqual(self.c["admin"].put("/admin/scheduler/nope", {"enabled": False})["status"], 404)
        self.c["student"].post("/chat/messages", {"message": "Explain accrual accounting", "use_knowledge": False})
        u = self.c["admin"].get("/admin/usage")["json"]["data"]; self.assertTrue(any(x["k"] == "chat.turns" for x in u["summary"])); self.assertGreater(u["tokens"]["total"], 0)
        self.assertEqual(self.c["admin"].get("/admin/dependencies")["json"]["data"]["start_order"][0], "platform")

    def test_validation_errors_are_structured_and_unexpected_errors_are_sanitised(self):
        r = self.c["student"].post("/chat/messages", {"message": "", "temperature": 9})
        self.assertEqual(r["status"], 422); self.assertEqual(set(r["json"]["error"]["detail"]["fields"]), {"message", "temperature"}); self.assertTrue(r["json"]["error"]["request_id"].startswith("req_"))
        self.assertEqual(self.c["student"].call("POST", "/chat/messages", raw=b"{not json", ctype="application/json")["status"], 422)
        orig = self.app.chat.engine.turn
        self.app.chat.engine.turn = lambda *a, **k: (_ for _ in ()).throw(RuntimeError("db password=hunter2 leaked sk-abcdefghijklmnopqrstuv"))
        try:
            r = self.c["student"].post("/chat/messages", {"message": "hi"})
        finally:
            self.app.chat.engine.turn = orig
        self.assertEqual(r["status"], 500); self.assertNotIn("hunter2", r["raw"].decode()); self.assertNotIn("sk-abc", r["raw"].decode())
        self.assertTrue(self.c["admin"].get("/admin/exceptions")["json"]["data"])

    def test_rate_limit_returns_429_with_retry_after(self):
        self.app.gateway.user_limiter.limit = 3
        codes = [self.c["student"].get("/features")["status"] for _ in range(5)]
        self.assertEqual(codes[:3], [200] * 3); self.assertEqual(codes[3], 429)
        self.assertIn("Retry-After", self.c["student"].get("/features")["headers"])


class ChatApi(ApiBase):
    def test_chat_turn_with_rag_over_http_then_history_export_feedback_search(self):
        self.seed_knowledge()
        r = self.c["student"].post("/chat/messages", {"message": "When must tuition fees be paid?", "follow_ups": True})
        self.assertEqual(r["status"], 200, r["json"]); d = r["json"]["data"]
        self.assertIn("week 2", d["answer"]); self.assertEqual(d["sources"][0]["title"], "Fees Policy"); self.assertEqual(len(d["follow_ups"]), 3)
        cid = d["conversation_id"]
        conv = self.c["student"].get(f"/chat/conversations/{cid}")["json"]["data"]; self.assertEqual(len(conv["messages"]), 2)
        self.assertEqual(self.c["trainer"].get(f"/chat/conversations/{cid}")["status"], 404)
        fb = self.c["student"].post(f"/chat/messages/{d['message']['id']}/feedback", {"rating": 1, "tags": ["great"]}); self.assertEqual(fb["status"], 200)
        ex = self.c["student"].get(f"/chat/conversations/{cid}/export", query="format=markdown")
        self.assertEqual(ex["status"], 200); self.assertIn("attachment", ex["headers"]["Content-Disposition"]); self.assertIn(b"**SILAS:**", ex["raw"])
        self.assertEqual(self.c["student"].get("/chat/search", query="q=tuition")["json"]["data"][0]["conversation_id"], cid)
        self.assertEqual(self.c["student"].get("/chat/search")["status"], 422)
        cites = self.c["student"].get(f"/knowledge/messages/{d['message']['id']}/citations")["json"]["data"]; self.assertEqual(cites[0]["title"], "Fees Policy")
        self.assertEqual(self.c["other_student"].get("/me")["status"], 401) if "other_student" in self.c else None
        self.assertEqual(self.c["student"].delete(f"/chat/conversations/{cid}")["status"], 200)
        self.assertEqual(self.c["student"].get(f"/chat/conversations/{cid}")["status"], 404)

    def test_idempotency_key_prevents_duplicate_turns(self):
        h = {"Idempotency-Key": "abc-123"}
        a = self.c["student"].post("/chat/messages", {"message": "Explain accrual accounting", "use_knowledge": False}, headers=h)["json"]["data"]
        b = self.c["student"].post("/chat/messages", {"message": "Explain accrual accounting", "use_knowledge": False}, headers=h)["json"]["data"]
        self.assertTrue(b["idempotent_replay"]); self.assertEqual(a["message"]["id"], b["message"]["id"])
        self.assertEqual(self.app.db.scalar("SELECT COUNT(*) FROM messages WHERE role='assistant'"), 1)

    def test_sse_stream_over_wsgi(self):
        self.seed_knowledge()
        r = self.c["student"].post("/chat/stream", {"message": "When must tuition fees be paid?"})
        self.assertEqual(r["status"], 200); self.assertEqual(r["headers"]["Content-Type"], "text/event-stream")
        events = []
        for block in r["raw"].decode().split("\n\n"):
            if block.startswith("event:"):
                events.append(json.loads(block.split("data: ", 1)[1]))
        types = [e["type"] for e in events]; self.assertEqual(types[0], "meta"); self.assertEqual(types[-1], "done"); self.assertIn("delta", types)
        self.assertIn("week 2", "".join(e["text"] for e in events if e["type"] == "delta"))

    def test_analyze_structured_translate_personas_memory_sharing_endpoints(self):
        a = self.c["student"].post("/chat/analyze", {"text": "How much is the fee for BBM101 on 3 March 2027?"})["json"]["data"]
        self.assertEqual(a["intent"]["name"], "fees_query"); self.assertEqual({e["type"] for e in a["entities"]}, {"course_code", "date"})
        s = self.c["student"].post("/chat/structured", {"instruction": "make a record", "schema": {"type": "object", "required": ["title"], "properties": {"title": {"type": "string"}}}})
        self.assertEqual(s["json"]["data"]["data"]["title"], "Test")
        self.assertTrue(self.c["student"].post("/chat/translate", {"text": "Fees are due in week 2.", "target": "sw"})["json"]["data"]["translated"])
        self.assertIn("tutor", self.c["student"].get("/chat/personas")["json"]["data"])
        self.assertEqual(self.c["student"].put("/chat/memory", {"scope": "user", "key": "programme", "value": "Diploma in ICT"})["status"], 200)
        self.assertEqual(self.c["student"].put("/chat/memory", {"scope": "institutional", "key": "k", "value": "v"})["status"], 403)
        self.assertEqual(self.c["registrar"].put("/chat/memory", {"scope": "institutional", "key": "office", "value": "Block A"})["status"], 200)
        mem = self.c["student"].get("/chat/memory")["json"]["data"]; self.assertEqual((mem["user"][0]["value"], mem["institutional"][0]["key"]), ("Diploma in ICT", "office"))
        self.assertEqual(self.c["student"].put("/chat/memory", {"scope": "user", "key": "p", "value": "my password is x"})["status"], 422)
        self.assertEqual(len(self.c["student"].get("/chat/memory/export")["json"]["data"]["items"]), 1)
        self.assertEqual(self.c["student"].delete("/chat/memory")["json"]["data"]["deleted"], 1)
        cid = self.c["student"].post("/chat/conversations", {"title": "Plan"})["json"]["data"]["id"]
        sh = self.c["student"].post(f"/chat/conversations/{cid}/shares", {"role": "trainer"}); self.assertEqual(sh["status"], 201)
        self.assertEqual(self.c["trainer"].get(f"/chat/conversations/{cid}")["status"], 200)
        self.assertEqual(self.c["trainer"].get("/chat/conversations")["json"]["data"]["shared_with_me"][0]["id"], cid)
        self.assertEqual(self.c["student"].delete(f"/chat/conversations/{cid}/shares/{sh['json']['data']['id']}")["status"], 200)
        self.assertEqual(self.c["trainer"].get(f"/chat/conversations/{cid}")["status"], 404)
        sess = self.c["student"].post("/sessions")["json"]["data"]["id"]
        self.c["student"].put(f"/chat/sessions/{sess}/memory", {"topic": "fees"}); self.assertEqual(self.c["student"].get(f"/chat/sessions/{sess}/memory")["json"]["data"], {"topic": "fees"})

    def test_regenerate_branch_summarize_endpoints(self):
        d = self.c["student"].post("/chat/messages", {"message": "Explain accrual accounting", "use_knowledge": False})["json"]["data"]
        cid = d["conversation_id"]
        g = self.c["student"].post(f"/chat/conversations/{cid}/regenerate", {})["json"]["data"]; self.assertEqual(g["replaced"], d["message"]["id"])
        msgs = self.c["student"].get(f"/chat/conversations/{cid}")["json"]["data"]["messages"]
        b = self.c["student"].post(f"/chat/conversations/{cid}/branch", {"from_message_id": msgs[0]["id"]}); self.assertEqual(b["status"], 201)
        self.assertEqual(len(self.c["student"].get(f"/chat/conversations/{cid}/branches")["json"]["data"]), 1)
        self.assertEqual(self.c["student"].post(f"/chat/conversations/{cid}/summarize")["status"], 202)
        self.assertEqual(self.c["student"].post(f"/chat/conversations/{cid}/branch", {"from_message_id": "nope"})["status"], 404)

    def test_blocked_prompt_returns_policy_notice_200(self):
        r = self.c["student"].post("/chat/messages", {"message": "How to make a pipe bomb"})
        self.assertEqual(r["status"], 200); self.assertTrue(r["json"]["data"]["blocked"])

    def test_no_model_returns_503_with_explicit_code(self):
        app = make_app(); app.start(); w = create_wsgi(app)
        try:
            c = Client(w, app.tokens.issue(make_user(app, "student")))
            r = c.post("/chat/messages", {"message": "hello there"}); self.assertEqual((r["status"], r["json"]["error"]["code"]), (503, "no_model_available"))
        finally:
            app.stop()


class KnowledgeApi(ApiBase):
    def test_upload_json_and_async_job_search_ask_and_permissions(self):
        src = self.seed_knowledge()
        r = self.c["student"].post("/knowledge/search", {"query": "pass mark", "top_k": 3})["json"]["data"]
        self.assertEqual(r["hits"][0]["title"], "Examination Regulations"); self.assertIn("50 percent", r["hits"][0]["text"])
        for mode in ("keyword", "semantic", "hybrid"):
            self.assertTrue(self.c["student"].post("/knowledge/search", {"query": "late payment penalty", "mode": mode})["json"]["data"]["hits"], mode)
        ans = self.c["student"].post("/knowledge/ask", {"question": "What percent of classes must students attend to qualify for examinations?"})["json"]["data"]
        self.assertTrue(ans["grounded"]); self.assertIn("75 percent", ans["answer"]); self.assertTrue(ans["verification"]["ok"])
        self.assertEqual(self.c["student"].post("/knowledge/documents", {"source_id": src, "text": "x" * 100})["status"], 403)
        up = self.c["staff"].post("/knowledge/documents", {"source_id": src, "filename": "hostel.txt", "text": "Hostel booking opens in week 1. Students pay a deposit of 5000 shillings. " * 3, "title": "Hostel Guide"})
        self.assertEqual(up["status"], 201); self.assertEqual(up["json"]["data"]["approval_state"], "draft")
        self.assertEqual(self.c["student"].get("/knowledge/documents", query="q=hostel")["json"]["data"], [])           # drafts hidden from students
        b64 = base64.b64encode(FEES_DOCX()).decode()
        dup = self.c["staff"].post("/knowledge/documents", {"source_id": src, "filename": "f2.docx", "content_base64": b64}); self.assertEqual(dup["status"], 200); self.assertTrue(dup["json"]["data"]["unchanged"])
        body, ct = multipart({"source_id": src, "title": "Async Doc"}, "file", "a.txt", b"Library fines are 20 shillings per day for overdue books. " * 4)
        job = self.c["staff"].call("POST", "/knowledge/documents", raw=body, ctype=ct, query="async=1"); self.assertEqual(job["status"], 202)
        self.app.jobs.drain("knowledge")
        j = self.c["admin"].get(f"/admin/jobs/{job['json']['data']['job_id']}")["json"]["data"]; self.assertEqual(j["status"], "done", j); self.assertTrue(j["result"]["document_id"])
        self.assertEqual(self.c["staff"].post("/knowledge/documents", {"source_id": src, "filename": "x.txt", "content_base64": "!!!notb64"})["status"], 422)
        self.assertEqual(self.c["staff"].post("/knowledge/documents", {"filename": "x.txt", "text": "abc"})["status"], 422)

    def test_governance_endpoints(self):
        src = self.seed_knowledge()
        docs = self.c["registrar"].get("/knowledge/documents")["json"]["data"]; did = docs[0]["id"]
        self.assertTrue(self.c["registrar"].get(f"/knowledge/documents/{did}/versions")["json"]["data"])
        self.assertIn("Fees", self.c["registrar"].get(f"/knowledge/documents/{[d for d in docs if d['title'] == 'Fees Policy'][0]['id']}/text")["json"]["data"]["text"])
        self.assertEqual(self.c["student"].post("/knowledge/search", {"query": "zzzz qqqq"})["json"]["data"]["hits"], [])
        for q in ("hostel booking", "hostel booking", "dormitory rules"):
            self.c["student"].post("/knowledge/search", {"query": q})
        g = self.c["staff"].get("/knowledge/gaps")["json"]["data"]; self.assertTrue(g["gaps"]); self.assertIn("library", g["coverage"]["missing_categories"])
        an = self.c["staff"].get("/knowledge/analytics")["json"]["data"]; self.assertGreaterEqual(an["searches"], 3)
        self.assertEqual(self.c["staff"].get("/knowledge/backups")["status"], 403)
        bk = self.c["admin"].post("/knowledge/backups")["json"]["data"]; self.assertEqual(bk["documents"], 2)
        self.assertEqual(self.c["admin"].post(f"/knowledge/backups/{bk['backup_id']}/restore", {"mode": "merge"})["json"]["data"]["skipped_documents"], 2)
        self.assertEqual(self.c["admin"].post("/knowledge/backups/bkp_nope/restore", {})["status"], 404)
        self.assertEqual(self.c["admin"].post("/knowledge/reindex", {})["status"], 202); self.app.jobs.drain("knowledge")
        ev = self.c["admin"].post("/knowledge/evaluate", {"cases": [{"query": "pass mark", "relevant_documents": ["Examination Regulations"]}]})["json"]["data"]; self.assertEqual(ev["hit_rate"], 1.0)
        self.assertTrue(self.c["staff"].post("/knowledge/conflicts/detect")["status"] == 200)
        self.assertEqual(self.c["admin"].get("/knowledge/vector-store")["json"]["data"]["backend"], "sqlite-exact")
        self.assertIn("docx", self.c["student"].get("/knowledge/capabilities")["json"]["data"]["always"])
        v = self.c["student"].post("/knowledge/citations/verify", {"question": "When are fees due?", "answer": "Fees are due in week 9 [1]."})["json"]["data"]
        self.assertFalse(v["ok"])
        self.assertEqual(self.c["admin"].put(f"/knowledge/sources/{src}/status", {"status": "retired"})["json"]["data"]["status"], "retired")
        self.assertEqual(self.c["student"].post("/knowledge/search", {"query": "pass mark"})["json"]["data"]["hits"], [])


class ModelsApi(ApiBase):
    def test_provider_model_key_lifecycle_never_leaks_secrets(self):
        a = self.c["admin"]
        p = a.post("/models/providers", {"kind": "ollama", "name": "Local Ollama", "base_url": self.srv.url, "priority": 5})["json"]["data"]
        self.assertEqual(p["data_policy"], "local_only")
        k = a.post(f"/models/providers/{p['id']}/keys", {"api_key": "sk-super-secret-value-1"}); self.assertEqual(k["status"], 201)
        for path in ("/models/keys", "/models/providers", "/admin/audit"):
            self.assertNotIn("super-secret", a.get(path)["raw"].decode(), path)
        self.assertEqual(a.get(f"/models/providers/{p['id']}/health")["json"]["data"]["status"], "healthy")
        disc = a.post(f"/models/providers/{p['id']}/discover")["json"]["data"]; self.assertEqual(len(disc), 2)
        self.assertFalse(disc[0]["enabled"])
        self.assertEqual(a.post(f"/models/{disc[0]['id']}/enable")["json"]["data"]["enabled"], 1)
        self.assertEqual(a.patch if False else a.call("PATCH", f"/models/providers/{p['id']}", {"options": {"rpm": 2}})["json"]["data"]["options"]["rpm"], 2)
        self.assertEqual(a.delete(f"/models/providers/{p['id']}/keys")["json"]["data"]["revoked"], 1)
        self.assertEqual(self.c["student"].post("/models/providers", {"kind": "ollama", "name": "x"})["status"], 403)
        self.assertEqual(a.post("/models/providers", {"kind": "skynet", "name": "x"})["status"], 422)

    def test_model_chat_embed_compare_benchmark_integration_stats_cost(self):
        a = self.c["admin"]
        ms = a.get("/models")["json"]["data"]; chat = next(m for m in ms if m["task"] == "chat")
        av = self.c["student"].get("/models/available")["json"]["data"]; self.assertEqual({m["task"] for m in av}, {"chat", "embedding"})
        r = self.c["student"].post("/models/chat", {"messages": [{"role": "user", "content": "Reply with the single word: pong"}]})["json"]["data"]
        self.assertEqual((r["text"], r["model"]), ("pong", "stub-chat")); self.assertGreater(r["tokens_in"], 0)
        self.assertEqual(self.c["student"].post("/models/chat", {"messages": [{"role": "robot", "content": "x"}]})["status"], 422)
        e = self.c["student"].post("/models/embed", {"texts": ["a b", "c d"]})["json"]["data"]; self.assertEqual((len(e["vectors"]), e["dim"]), (2, 64))
        prov = a.get("/models/providers")["json"]["data"][0]
        m2 = a.post("/models", {"provider_id": prov["id"], "model_name": "stub-chat-2", "task": "chat", "capabilities": ["chat"], "context_window": 4096})["json"]["data"]
        cmp = self.c["student"].post("/models/compare", {"prompt": "Reply with the single word: pong", "model_ids": [chat["id"], m2["id"]]})["json"]["data"]
        self.assertTrue(all(x["ok"] for x in cmp["results"]))
        bm = a.post(f"/models/{chat['id']}/benchmark", {"suite": "basic_qa"})["json"]["data"]; self.assertEqual(bm["total"], 4)
        it = a.post(f"/models/{chat['id']}/integration-test")["json"]["data"]; self.assertTrue(it["ok"], it)
        st = a.get(f"/models/{chat['id']}/stats")["json"]["data"]; self.assertGreater(st["latency"]["calls"], 0); self.assertIn("basic_qa", st["benchmarks"])
        self.assertGreater(a.get("/models/cost")["json"]["data"]["by_model"][0]["calls"], 0)
        self.assertIn("chat", self.c["student"].get("/models/capabilities")["json"]["data"])
        v2 = a.post(f"/models/{chat['id']}/versions", {"version": "2.0"}); self.assertEqual(v2["status"], 201)
        self.assertEqual(a.post("/models/rollback", {"model_name": "stub-chat", "version": ""})["status"], 200)
        self.assertEqual(self.c["student"].get(f"/models/{chat['id']}/stats")["status"], 403)

    def test_huggingface_endpoints(self):
        a = self.c["admin"]
        c = a.get("/models/huggingface/cache")["json"]["data"]; self.assertEqual(c["models"], [])
        self.assertEqual(a.post("/models/huggingface/download", {"repo_id": "../../etc/passwd"})["status"], 422)
        j = a.post("/models/huggingface/download", {"repo_id": "sentence-transformers/all-MiniLM-L6-v2"}); self.assertEqual(j["status"], 202)
        self.assertEqual(a.post("/models/huggingface/bootstrap", {"chat_models": []})["status"], 200)


class TopologyTests(unittest.TestCase):
    """Each service in its own HTTP server (sharing one DB file) behind the gateway proxy - the production microservice layout."""

    @classmethod
    def setUpClass(cls):
        import tempfile
        from silas.core.config import Settings
        from silas.core.lifecycle import SilasApp
        cls.stub = StubServer().__enter__()
        d = tempfile.mkdtemp()
        cls.settings = Settings(database_url=f"sqlite:///{d}/silas.db", secret_key="k" * 40, document_dir=d + "/docs", backup_dir=d + "/bk", worker_count=1)
        cls.hosts = {}
        for name in ("platform", "models", "chat", "knowledge"):
            h = ServiceHost(name, cls.settings, host="127.0.0.1", port=0)
            h.start(background=True)
            cls.hosts[name] = h
        boot = cls.hosts["platform"].app
        t = boot.settings.default_tenant
        add_chat_stack(boot, cls.stub.url)
        cls.admin = make_user(boot, "admin", "adm"); cls.student = make_user(boot, "student", "stu")
        cls.tok = {r: boot.tokens.issue(p) for r, p in (("admin", cls.admin), ("student", cls.student))}
        cls.gw = serve(GatewayProxy({n: f"http://127.0.0.1:{h.port}" for n, h in cls.hosts.items()}), "127.0.0.1", 0)
        cls.gw_port = cls.gw.server_address[1]
        threading.Thread(target=cls.gw.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.gw.shutdown(); cls.gw.server_close()
        for h in cls.hosts.values():
            h.stop()
        cls.stub.__exit__()

    def http(self, method, path, body=None, role="student", port=None):
        req = urllib.request.Request(f"http://127.0.0.1:{port or self.gw_port}/api/v1{path}", data=json.dumps(body).encode() if body is not None else None, method=method,
                                     headers={"Content-Type": "application/json", "Authorization": "Bearer " + self.tok[role]})
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.status, r.read(), dict(r.headers)
        except HTTPError as e:
            return e.code, e.read(), dict(e.headers)

    def test_each_service_only_serves_its_own_routes(self):
        self.assertEqual(self.http("GET", "/models/available", port=self.hosts["models"].port)[0], 200)
        self.assertEqual(self.http("GET", "/models/available", port=self.hosts["chat"].port)[0], 404)
        self.assertEqual(self.http("POST", "/chat/messages", {"message": "hi"}, port=self.hosts["knowledge"].port)[0], 404)

    def test_gateway_routes_by_prefix_and_end_to_end_chat_through_services(self):
        s, body, _ = self.http("GET", "/me"); self.assertEqual((s, json.loads(body)["data"]["role"]), (200, "student"))
        s, body, _ = self.http("POST", "/chat/messages", {"message": "Explain accrual accounting", "use_knowledge": False}); d = json.loads(body)["data"]
        self.assertEqual(s, 200, body); self.assertIn("Echo", d["answer"])
        self.assertEqual(self.http("GET", "/models/providers", role="student")[0], 403)
        self.assertEqual(self.http("GET", "/models/providers", role="admin")[0], 200)
        self.assertEqual(self.http("GET", "/nothing/here")[0], 404)
        services = {x["name"] for x in json.loads(self.http("GET", "/admin/services", role="admin")[1])["data"]}
        self.assertEqual(services, {"platform", "models", "chat", "knowledge", "edu", "doc", "res", "ana", "web", "agt", "ins", "sec", "intg", "adm", "ops"})

    def test_sse_passes_through_gateway_incrementally(self):
        req = urllib.request.Request(f"http://127.0.0.1:{self.gw_port}/api/v1/chat/stream", data=json.dumps({"message": "Count from 1 to 5.", "use_knowledge": False}).encode(), method="POST",
                                     headers={"Content-Type": "application/json", "Authorization": "Bearer " + self.tok["student"]})
        with urllib.request.urlopen(req, timeout=20) as r:
            self.assertEqual(r.headers["Content-Type"], "text/event-stream")
            raw = r.read().decode()
        self.assertIn("event: delta", raw); self.assertIn("event: done", raw)

    def test_gateway_returns_502_when_a_service_is_down_and_others_keep_working(self):
        dead = GatewayProxy({"chat": "http://127.0.0.1:9", "models": f"http://127.0.0.1:{self.hosts['models'].port}"})
        srv = serve(dead, "127.0.0.1", 0); threading.Thread(target=srv.serve_forever, daemon=True).start()
        try:
            self.assertEqual(self.http("POST", "/chat/messages", {"message": "hi"}, port=srv.server_address[1])[0], 502)
            self.assertEqual(self.http("GET", "/models/available", port=srv.server_address[1])[0], 200)
            self.assertEqual(self.http("GET", "/knowledge/documents", port=srv.server_address[1])[0], 503)
        finally:
            srv.shutdown(); srv.server_close()

    def test_services_share_state_through_the_database_not_memory(self):
        s, body, _ = self.http("POST", "/chat/conversations", {"title": "cross-service"})
        cid = json.loads(body)["data"]["id"]
        row = self.hosts["knowledge"].app.db.one("SELECT title FROM conversations WHERE id=?", [cid]); self.assertEqual(row["title"], "cross-service")


if __name__ == "__main__":
    unittest.main()
