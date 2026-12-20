"""MOD001-MOD008 adapter conformance against the local protocol stub (live-provider verification is BLACK)."""
import json
import unittest
from silas.errors import ProviderError, ValidationError
from silas.models.base import ChatMessage, ChatRequest, ProviderConfig
from silas.models.factory import ADAPTERS, build_adapter
from tests.fixtures.stub_servers import StubServer

REQ = lambda: ChatRequest([ChatMessage("system", "be brief"), ChatMessage("user", "Reply with the single word: pong")], model="stub-chat", max_tokens=32)


class AdapterTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = StubServer().__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.srv.__exit__()

    def adapter(self, kind, base_suffix="", **opts):
        return build_adapter(ProviderConfig(id=f"p-{kind}", kind=kind, base_url=self.srv.url + base_suffix, api_key="key-1234567890", options=opts))

    def _conformance(self, ad):
        r = ad.chat(REQ())
        self.assertEqual(r.text.strip(), "pong")
        self.assertGreater(r.usage.total, 0)
        chunks = list(ad.stream(REQ()))
        self.assertEqual("".join(c.delta for c in chunks).strip(), "pong")
        self.assertTrue(any(c.usage for c in chunks) or r.usage.total)
        self.assertEqual(ad.health()["status"], "healthy")

    def test_MOD001_factory_knows_all_kinds(self):
        for k in ("openai_compatible", "gemini", "anthropic", "deepseek", "ollama", "huggingface", "huggingface_local", "custom"):
            self.assertIn(k, ADAPTERS)
        with self.assertRaises(ValidationError):
            build_adapter(ProviderConfig("x", "nope"))

    def test_MOD002_openai_compatible(self):
        ad = self.adapter("openai_compatible", "/v1")
        self._conformance(ad)
        e = ad.embed(["a b c", "d e f"], "stub-embed")
        self.assertEqual((len(e.vectors), e.dim), (2, 64))
        auth = [r for r in self.srv.state.requests if r["method"] == "POST" and r["path"].endswith("/chat/completions")][-1]["headers"]
        self.assertEqual(auth.get("authorization"), "Bearer key-1234567890")

    def test_MOD002_json_mode_sets_response_format(self):
        ad = self.adapter("openai_compatible", "/v1")
        ad.chat(ChatRequest([ChatMessage("user", 'give JSON {"ok": true}')], model="m", json_mode=True))
        body = [r for r in self.srv.state.requests if r["method"] == "POST"][-1]["body"]
        self.assertEqual(body["response_format"], {"type": "json_object"})

    def test_MOD003_gemini(self):
        ad = self.adapter("gemini", "/v1beta")
        self._conformance(ad)
        self.assertEqual(ad.embed(["x", "y"], "text-embedding-004").dim, 64)
        last = [r for r in self.srv.state.requests if ":generateContent" in r["path"]][-1]
        self.assertEqual(last["headers"].get("x-goog-api-key"), "key-1234567890")
        self.assertIn("systemInstruction", last["body"])

    def test_MOD004_anthropic(self):
        ad = self.adapter("anthropic", "/v1")
        self._conformance(ad)
        last = [r for r in self.srv.state.requests if r["path"].endswith("/messages")][-1]
        self.assertEqual(last["body"]["system"], "be brief")
        self.assertEqual(last["headers"].get("x-api-key"), "key-1234567890")
        self.assertEqual(last["body"]["messages"][0]["role"], "user")

    def test_MOD004_anthropic_merges_same_role_and_starts_with_user(self):
        ad = self.adapter("anthropic", "/v1")
        p = ad._payload(ChatRequest([ChatMessage("assistant", "hi"), ChatMessage("user", "a"), ChatMessage("user", "b")], model="m"), False)
        self.assertEqual([m["role"] for m in p["messages"]], ["user", "assistant", "user"])
        self.assertIn("a\n\nb", p["messages"][2]["content"])

    def test_MOD005_deepseek(self):
        ad = self.adapter("deepseek", "/v1")
        self.assertEqual(ad.chat(REQ()).text.strip(), "pong")
        self.assertIn("deepseek", ad.kind)

    def test_MOD006_ollama(self):
        ad = self.adapter("ollama")
        self._conformance(ad)
        self.assertEqual(ad.embed(["x"], "m").dim, 64)
        self.assertEqual(ad.list_models()[0]["name"], "stub-chat")

    def test_MOD007_huggingface_inference_router_is_openai_compatible(self):
        ad = self.adapter("huggingface", "/v1")
        self._conformance(ad)
        self.assertEqual(ad.embed(["x"], "sentence-transformers/all-MiniLM-L6-v2").dim, 64)

    def test_MOD008_custom_institutional(self):
        ad = self.adapter("custom", request_template={"prompt": "{{prompt}}", "max": "{{max_tokens}}", "temp": "{{temperature}}"}, response_path="result.output.0.text",
                          usage_paths={"tokens_in": "usage.in", "tokens_out": "usage.out"})
        r = ad.chat(REQ())
        self.assertEqual(r.text.strip(), "pong")
        self.assertEqual((r.usage.tokens_in, r.usage.tokens_out), (5, 3))
        body = [x for x in self.srv.state.requests if x["path"].endswith("/generate")][-1]["body"]
        self.assertEqual(body["max"], 32)    # whole-value placeholders keep native types
        with self.assertRaises(ValidationError):
            build_adapter(ProviderConfig("c", "custom", self.srv.url))
        bad = self.adapter("custom", request_template={"p": "{{prompt}}"}, response_path="nope.here")
        with self.assertRaises(ProviderError):
            bad.chat(REQ())

    def test_errors_are_classified_retryable(self):
        ad = self.adapter("openai_compatible", "/v1")
        self.srv.state.fail_next, self.srv.state.fail_status = 1, 503
        with self.assertRaises(ProviderError) as cm:
            ad.chat(REQ())
        self.assertTrue(cm.exception.retryable)
        self.srv.state.fail_next, self.srv.state.fail_status = 1, 400
        with self.assertRaises(ProviderError) as cm:
            ad.chat(REQ())
        self.assertFalse(cm.exception.retryable)

    def test_unreachable_provider(self):
        ad = build_adapter(ProviderConfig("dead", "ollama", "http://127.0.0.1:9"))
        with self.assertRaises(ProviderError) as cm:
            ad.chat(REQ())
        self.assertTrue(cm.exception.retryable)
        self.assertEqual(ad.health()["status"], "unhealthy")

    def test_api_key_never_in_error_message(self):
        ad = self.adapter("openai_compatible", "/v1")
        self.srv.state.fail_next, self.srv.state.fail_status = 1, 500
        with self.assertRaises(ProviderError) as cm:
            ad.chat(REQ())
        self.assertNotIn("key-1234567890", str(cm.exception))


if __name__ == "__main__":
    unittest.main()
