"""MOD009-MOD035: registry, versions, keys, routing, fallback, failover, balancing, limits, context, normalisation, prompts,
benchmarking, comparison, integration testing, batch and streaming."""
import threading
import time
import unittest

from silas.core.security import Principal
from silas.errors import (Conflict, ForbiddenPolicy, NoModelAvailable, NotFound, RateLimited, ValidationError)
from silas.models.base import ChatMessage, ChatRequest, StreamChunk
from silas.models.batch import BatchProcessor
from silas.models.context import ContextWindowManager, count_messages, truncate_middle
from silas.models.monitoring import BENCH_SUITES, percentile
from silas.models.normalize import detect_repetition, extract_json, normalize_text, validate_response
from silas.models.prompts import PromptOptimizer, detect_family
from silas.models.registry import CircuitBreaker, infer_capabilities
from silas.models.router import Requirements, analyse_request
from silas.models.streaming import StreamHandle, run_stream, to_sse
from tests.fixtures.stub_servers import StubServer
from tests.helpers import add_chat_stack, make_app, make_user


class RegistryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = StubServer().__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.srv.__exit__()

    def setUp(self):
        self.srv.state.fail_next = 0
        self.app = make_app()
        self.t = self.app.settings.default_tenant
        self.admin = make_user(self.app, "admin")
        self.prov, self.chat, self.emb = add_chat_stack(self.app, self.srv.url)

    def test_MOD009_register_and_conflicts(self):
        self.assertEqual(self.chat["task"], "chat")
        with self.assertRaises(Conflict):
            self.app.model_registry.register_model(self.t, self.prov["id"], "stub-chat")
        with self.assertRaises(ValidationError):
            self.app.model_registry.register_model(self.t, self.prov["id"], "x", capabilities=["telepathy"])
        with self.assertRaises(ValidationError):
            self.app.model_registry.register_provider(self.t, "nope", "bad")
        with self.assertRaises(ValidationError):
            self.app.model_registry.register_provider(self.t, "ollama", "bad", base_url="ftp://x")

    def test_MOD010_discovery_registers_unknown_models_disabled(self):
        found = self.app.model_registry.discover(self.prov["id"])
        self.assertEqual(found, [])     # both already registered
        self.srv.state.models.append("new-embed-v2")
        try:
            found = self.app.model_registry.discover(self.prov["id"])
            self.assertEqual([m["model_name"] for m in found], ["new-embed-v2"])
            self.assertEqual(found[0]["task"], "embedding")
            self.assertFalse(found[0]["enabled"])
            self.assertEqual(found[0]["status"], "discovered")
            self.assertEqual(found[0]["context_window"], 8192)
        finally:
            self.srv.state.models.remove("new-embed-v2")

    def test_MOD011_configure_provider(self):
        p = self.app.model_registry.configure_provider(self.prov["id"], priority=10, options={"timeout_s": 5, "rpm": 30})
        self.assertEqual(p["priority"], 10)
        self.assertEqual(p["options"]["rpm"], 30)
        with self.assertRaises(ValidationError):
            self.app.model_registry.configure_provider(self.prov["id"], kind="ollama")
        with self.assertRaises(ValidationError):
            self.app.model_registry.configure_provider(self.prov["id"], data_policy="open_season")

    def test_MOD012_versions_and_rollback(self):
        v2 = self.app.model_registry.new_version(self.chat["id"], "2.0", context_window=16384)
        self.assertEqual(v2["context_window"], 16384)
        old = self.app.model_registry.get_model(self.chat["id"])
        self.assertEqual((old["status"], old["enabled"]), ("deprecated", 0))
        self.assertEqual(len(self.app.model_registry.versions(self.t, "stub-chat")), 2)
        with self.assertRaises(Conflict):
            self.app.model_registry.new_version(self.chat["id"], "2.0")
        self.app.model_registry.rollback_version(self.t, "stub-chat", "")
        self.assertTrue(self.app.model_registry.get_model(self.chat["id"])["enabled"])
        self.assertFalse(self.app.model_registry.get_model(v2["id"])["enabled"])
        with self.assertRaises(NotFound):
            self.app.model_registry.rollback_version(self.t, "stub-chat", "9.9")

    def test_MOD013_capability_inference_and_matrix(self):
        self.assertEqual(infer_capabilities("BAAI/bge-small-en-v1.5"), ("embedding", ["embeddings"]))
        self.assertEqual(infer_capabilities("cross-encoder/ms-marco-MiniLM-L-6-v2")[0], "rerank")
        task, caps = infer_capabilities("Qwen/Qwen2.5-VL-7B-Instruct")
        self.assertIn("vision", caps)
        m = self.app.model_registry.capability_matrix(self.t)
        self.assertIn("stub-chat", m["chat"])
        self.assertIn("stub-embed", m["embeddings"])

    def test_MOD017_availability_and_breaker(self):
        self.assertTrue(self.app.model_registry.provider_available(self.prov["id"], probe=True))
        b = CircuitBreaker(threshold=2, cooldown_s=0.05)
        b.failure(); self.assertTrue(b.allow()); b.failure()
        self.assertEqual(b.state, "open"); self.assertFalse(b.allow())
        time.sleep(0.06)
        self.assertEqual(b.state, "half_open"); b.success(); self.assertEqual(b.state, "closed")
        bad = self.app.model_registry.register_provider(self.t, "ollama", "dead", base_url="http://127.0.0.1:9")
        self.assertEqual(self.app.model_registry.probe(bad["id"])["status"], "unhealthy")

    def test_cloud_provider_without_key_is_unavailable_not_erroring(self):
        p = self.app.model_registry.register_provider(self.t, "anthropic", "claude-cloud")
        self.assertFalse(self.app.model_registry.provider_available(p["id"]))

    def test_MOD028_MOD029_keys_encrypted_masked_rotated(self):
        k = self.app.model_keys
        rows = k.list(self.t)
        self.assertTrue(rows and "ciphertext" not in rows[0] and rows[0]["fingerprint"].startswith("sha256:"))
        raw = self.app.db.scalar("SELECT ciphertext FROM provider_keys WHERE provider_id=?", [self.prov["id"]])
        self.assertNotIn("sk-test-key", raw)
        self.assertEqual(k.get_secret(self.t, self.prov["id"]), "sk-test-key-123456")
        k.store(self.t, self.prov["id"], "sk-rotated-key-999999", created_by="admin")
        self.assertEqual(k.get_secret(self.t, self.prov["id"]), "sk-rotated-key-999999")
        self.assertEqual(sum(1 for r in k.list(self.t) if r["active"]), 1)
        with self.assertRaises(ValidationError):
            k.store(self.t, self.prov["id"], "short")
        k.store(self.t, self.prov["id"], "sk-expiring-key-1111", expires_at=time.time() - 1)
        self.assertIsNone(k.get_secret(self.t, self.prov["id"]))
        self.assertEqual(k.revoke(self.t, self.prov["id"]), 1)
        chain = self.app.audit.verify_chain()
        self.assertTrue(chain["ok"])
        self.assertFalse(any("sk-" in str(a["detail"]) for a in self.app.audit.search(action="model.key.*")))

    def test_data_policy_blocks_confidential_to_external(self):
        ext = self.app.model_registry.get_provider(self.prov["id"])
        self.assertTrue(self.app.model_registry.policy_allows(ext, "restricted"))     # local_only provider
        self.app.model_registry.configure_provider(self.prov["id"], data_policy="external")
        ext = self.app.model_registry.get_provider(self.prov["id"])
        self.assertTrue(self.app.model_registry.policy_allows(ext, "internal"))
        self.assertFalse(self.app.model_registry.policy_allows(ext, "confidential"))
        self.app.config.set("ai.external.allow_confidential", True, tenant_id=self.t)
        self.assertTrue(self.app.model_registry.policy_allows(ext, "confidential"))
        self.assertFalse(self.app.model_registry.policy_allows(ext, "restricted"))
        self.app.config.set("ai.external.allow_confidential", False, tenant_id=self.t)
        with self.assertRaises(NoModelAvailable):
            self.app.models.chat(self.admin, [ChatMessage("user", "hi")], classification="confidential")


class RoutingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.a, cls.b = StubServer().__enter__(), StubServer().__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.a.__exit__(); cls.b.__exit__()

    def setUp(self):
        for s in (self.a, self.b):
            s.state.fail_next = 0
            s.state.requests.clear()
        self.app = make_app()
        self.t = self.app.settings.default_tenant
        self.p = make_user(self.app, "student")
        self.pa, self.ma, _ = add_chat_stack(self.app, self.a.url, name="A", priority=10, with_embeddings=False)
        self.pb, self.mb, _ = add_chat_stack(self.app, self.b.url, name="B", priority=20, with_embeddings=False)

    def chat(self, text="Reply with the single word: pong", **kw):
        return self.app.models.chat(self.p, [ChatMessage("user", text)], **kw)

    def test_MOD014_selection_prefers_priority_and_records_usage(self):
        r = self.chat()
        self.assertEqual(r.text, "pong")
        self.assertEqual(r.provider_id, self.pa["id"])
        self.assertGreater(r.cost, 0)
        self.assertEqual(self.app.model_monitor.token_usage(tenant_id=self.t)["calls"], 1)

    def test_MOD015_request_analysis_drives_strategy(self):
        low = analyse_request([ChatMessage("user", "hi there")])
        high = analyse_request([ChatMessage("user", "Analyze and compare the audit implications of IFRS 16 versus GAAP lease accounting step by step")])
        code = analyse_request([ChatMessage("user", "```python\ndef f(x): return x\n``` why does this raise?")])
        self.assertEqual(low["complexity"], "low")
        self.assertEqual(high["complexity"], "high")
        self.assertTrue(code["code"])
        router = self.app.model_router
        self.assertEqual(router.choose_strategy(Requirements(), high), "quality")
        self.assertEqual(router.choose_strategy(Requirements(), low), "latency")
        self.assertEqual(router.choose_strategy(Requirements(strategy="cost"), high), "cost")

    def test_MOD016_fallback_when_first_model_fails(self):
        self.a.state.fail_next, self.a.state.fail_status = 99, 500
        r = self.chat()
        self.assertEqual(r.provider_id, self.pb["id"])
        self.assertGreaterEqual(r.routing["fallbacks"], 1)
        self.assertTrue(r.routing["errors"])
        self.a.state.fail_next = 0

    def test_MOD027_provider_failover_trips_breaker_and_skips(self):
        self.a.state.fail_next, self.a.state.fail_status = 999, 503
        for _ in range(4):      # preferring A forces it to be tried first each time, so its failures accumulate
            self.chat(prefer_model=self.ma["id"])
        self.assertEqual(self.app.model_registry.breaker(self.pa["id"]).state, "open")
        before = len([r for r in self.a.state.requests if r["method"] == "POST"])
        self.chat(prefer_model=self.ma["id"])
        self.assertEqual(len([r for r in self.a.state.requests if r["method"] == "POST"]), before)   # provider A skipped entirely
        events = self.app.events.recent("model.failover")
        self.assertTrue(events)
        self.a.state.fail_next = 0

    def test_unreliable_provider_is_demoted_by_error_rate(self):
        self.a.state.fail_next, self.a.state.fail_status = 99, 500
        self.chat()
        order = [c.provider["id"] for c in self.app.model_router.rank(self.t, Requirements(), [ChatMessage("user", "hi")])[0]]
        self.assertEqual(order[0], self.pb["id"])
        self.a.state.fail_next = 0

    def test_all_models_failing_raises_no_model_available_never_fake_text(self):
        for s in (self.a, self.b):
            s.state.fail_next, s.state.fail_status = 999, 500
        with self.assertRaises(NoModelAvailable) as cm:
            self.chat()
        self.assertIn("errors", cm.exception.detail)
        for s in (self.a, self.b):
            s.state.fail_next = 0

    def test_no_models_registered_is_explicit(self):
        app = make_app()
        with self.assertRaises(NoModelAvailable):
            app.models.chat(make_user(app), [ChatMessage("user", "hello")])

    def test_MOD025_load_balancing_between_equal_models(self):
        self.app.model_registry.configure_provider(self.pb["id"], priority=10)
        counts = {self.pa["id"]: 0, self.pb["id"]: 0}
        for _ in range(10):
            counts[self.chat(strategy="balanced").provider_id] += 1
        self.assertGreater(min(counts.values()), 0, counts)

    def test_MOD031_capability_based_selection(self):
        self.app.model_registry.update_model(self.mb["id"], capabilities=["chat", "stream", "vision"])
        r = self.chat(capabilities=["vision"])
        self.assertEqual(r.provider_id, self.pb["id"])
        with self.assertRaises(NoModelAvailable):
            self.chat(capabilities=["tools"])

    def test_context_window_requirement_excludes_small_models(self):
        self.app.model_registry.update_model(self.ma["id"], context_window=256)
        cands, _ = self.app.model_router.rank(self.t, Requirements(min_context=2000), [ChatMessage("user", "x")])
        self.assertEqual([c.provider["id"] for c in cands], [self.pb["id"]])

    def test_MOD026_provider_rate_limit_triggers_fallback(self):
        self.app.model_limiter.configure(self.pa["id"], rpm=1, tpm=None)
        self.chat(); r2 = self.chat()
        self.assertEqual(r2.provider_id, self.pb["id"])
        with self.assertRaises(RateLimited):
            self.app.model_limiter.acquire(self.pa["id"], 1)
        self.app.model_limiter.configure(self.pb["id"], rpm=None, tpm=100)
        with self.assertRaises(RateLimited):
            self.app.model_limiter.acquire(self.pb["id"], 500)

    def test_MOD019_latency_and_MOD020_cost_monitoring(self):
        for _ in range(3):
            self.chat()
        sa, sb = (self.app.model_monitor.latency_stats(m["id"]) for m in (self.ma, self.mb))
        self.assertEqual(sa["calls"] + sb["calls"], 3)       # calls are shared across both equal models
        self.assertTrue(sa["p95_ms"] is not None or sb["p95_ms"] is not None)
        cost = self.app.model_monitor.cost_summary(self.t)
        self.assertGreater(cost[0]["cost"], 0)
        self.app.config.set("ai.budget.monthly", 0.0000001, tenant_id=self.t)
        with self.assertRaises(RateLimited):
            self.chat()
        self.app.config.set("ai.budget.monthly", 1000, tenant_id=self.t)
        self.assertFalse(self.app.model_monitor.check_budget(self.t)["exceeded"])

    def test_MOD021_token_quota(self):
        self.chat()
        self.app.config.set("quota.tokens.user", 1, tenant_id=self.t)
        with self.assertRaises(RateLimited):
            self.chat()

    def test_MOD018_benchmark_runs_programmatic_suites(self):
        r = self.app.model_benchmarker_run(self.ma["id"], "basic_qa") if hasattr(self.app, "model_benchmarker_run") else self.app.models.benchmarker.run(self.ma["id"], "basic_qa")
        self.assertEqual(r["total"], len(BENCH_SUITES["basic_qa"]))
        self.assertIn(r["passed"], range(0, r["total"] + 1))
        self.assertTrue(any(c["case"] == "capital" and c["passed"] for c in r["cases"]))
        self.assertIsNotNone(self.app.models.benchmarker.quality_score(self.ma["id"]))
        with self.assertRaises(ValueError):
            self.app.models.benchmarker.run(self.ma["id"], "nope")

    def test_MOD030_provider_comparison(self):
        out = self.app.models.compare(self.p, "Reply with the single word: pong", [self.ma["id"], self.mb["id"]], reference="pong")
        self.assertEqual(len(out["results"]), 2)
        self.assertTrue(all(r["ok"] for r in out["results"]))
        self.assertEqual(out["results"][0]["similarity_to_reference"], 1.0)
        self.assertIn(out["summary"]["fastest"], ("stub-chat",))
        with self.assertRaises(ValidationError):
            self.app.models.compare(self.p, "x", [self.ma["id"]])

    def test_MOD035_integration_test_harness(self):
        admin = make_user(self.app, "admin")
        rep = self.app.models.integration_test(admin, self.ma["id"])
        names = {c["check"]: c["passed"] for c in rep["checks"]}
        self.assertTrue(rep["ok"], rep)
        self.assertEqual(set(names), {"health", "chat", "stream", "json_mode", "long_context"})

    def test_MOD024_batch_processing_isolates_failures_and_keeps_order(self):
        calls = {"n": 0}
        def fn(x):
            if x == 3:
                raise RuntimeError("boom")
            calls["n"] += 1
            return x * 2
        res = BatchProcessor(concurrency=3, retries=1, backoff_s=0.001).map(list(range(6)), fn)
        self.assertEqual([r.value for r in res if r.ok], [0, 2, 4, 8, 10])
        self.assertFalse(res[3].ok); self.assertEqual(res[3].attempts, 2)
        groups = BatchProcessor.split_for_embedding(["word " * 400] * 5, max_items=10, max_tokens=1000)
        self.assertTrue(all(len(g) <= 2 for g in groups) and sum(len(g) for g in groups) == 5)
        vecs = BatchProcessor().embed_all(["a", "b", "c"], lambda xs: [[float(len(x))] for x in xs])
        self.assertEqual(vecs, [[1.0], [1.0], [1.0]])


class PureLogicTests(unittest.TestCase):
    def test_MOD022_context_fit_keeps_system_and_last_turn(self):
        msgs = [ChatMessage("system", "SYS")] + [ChatMessage("user" if i % 2 == 0 else "assistant", f"turn{i} " + "lorem ipsum " * 200) for i in range(30)]
        msgs.append(ChatMessage("user", "FINAL QUESTION"))
        rep = ContextWindowManager().fit(msgs, context_window=2048, reserve_output=256)
        self.assertTrue(rep.fits)
        self.assertEqual(rep.messages[0].content, "SYS")
        self.assertEqual(rep.messages[-1].content, "FINAL QUESTION")
        self.assertGreater(rep.dropped, 0)
        s = ContextWindowManager().fit(msgs, context_window=2048, reserve_output=256, summarizer=lambda dropped: "earlier: fees")
        self.assertTrue(s.summarized and any("earlier: fees" in m.content for m in s.messages))
        huge = [ChatMessage("system", "S"), ChatMessage("user", "x " * 20000)]
        h = ContextWindowManager().fit(huge, context_window=1024, reserve_output=128)
        self.assertTrue(h.fits and "omitted" in h.messages[-1].content)
        self.assertEqual(truncate_middle("short", 100), "short")

    def test_MOD033_normalization(self):
        t, info = normalize_text("<think>secret reasoning</think>Answer<|im_end|>  \r\n\r\n\r\n\r\nMore\u200b")
        self.assertEqual(t, "Answer\n\nMore")
        self.assertTrue(info["reasoning_removed"])
        self.assertEqual(normalize_text("Hello <think>never closed")[0], "Hello")
        self.assertEqual(extract_json('prose {"a": {"b": [1, "}"]}} tail'), {"a": {"b": [1, "}"]}})
        self.assertEqual(extract_json("```json\n[1,2]\n```"), [1, 2])
        with self.assertRaises(ValueError):
            extract_json("no json")

    def test_MOD034_validation(self):
        self.assertFalse(validate_response("").ok)
        self.assertIn("truncated", validate_response("ok text", finish_reason="length").warnings[0])
        self.assertTrue(detect_repetition("the cat sat on the mat " * 60))
        self.assertFalse(validate_response("the cat sat on the mat " * 60).ok)
        schema = {"type": "object", "required": ["n"], "properties": {"n": {"type": "integer", "minimum": 1}, "tags": {"type": "array", "items": {"type": "string"}}}}
        self.assertTrue(validate_response('{"n": 2, "tags": ["a"]}', json_schema=schema).ok)
        self.assertIn(".n: below minimum", validate_response('{"n": 0}', json_schema=schema).issues)
        self.assertFalse(validate_response('{"n": true}', json_schema=schema).ok)
        self.assertFalse(validate_response("{broken", expect_json=True).ok)
        self.assertTrue(validate_response("I'm sorry, but I can't do that.").warnings)
        self.assertFalse(validate_response("contains SECRET", forbidden_substrings=["secret"]).ok)

    def test_MOD032_prompt_optimization_per_family(self):
        self.assertEqual(detect_family("meta-llama/Llama-3.1-8B-Instruct"), "llama")
        self.assertEqual(detect_family("google/gemma-2-2b-it"), "gemma")
        self.assertEqual(detect_family("Qwen/Qwen2.5-7B-Instruct"), "qwen")
        self.assertEqual(detect_family("mystery"), "default")
        opt = PromptOptimizer()
        req = ChatRequest([ChatMessage("system", "Be formal."), ChatMessage("user", "hi"), ChatMessage("user", "again")], model="mistralai/Mistral-7B-Instruct", json_mode=True)
        out = opt.optimize(req, supports_json_mode=False)
        self.assertEqual([m.role for m in out.messages], ["user"])               # no system role; merged alternation
        self.assertIn("Be formal.", out.messages[0].content)
        self.assertIn("valid JSON", out.messages[0].content)
        self.assertIn("</s>", out.stop)
        gpt = opt.optimize(ChatRequest([ChatMessage("user", "x")], model="gpt-4o", json_mode=True), supports_json_mode=True)
        self.assertTrue(gpt.json_mode)
        small = opt.optimize(ChatRequest([ChatMessage("user", "x")], model="HuggingFaceTB/SmolLM2-360M-Instruct", temperature=0.9), supports_json_mode=False)
        self.assertEqual(small.temperature, 0.5)

    def test_MOD023_streaming_events_stop_sequences_and_cancel(self):
        ch = [StreamChunk("Hel"), StreamChunk("lo wor"), StreamChunk("ld END_"), StreamChunk("OF_TEXT ignored"), StreamChunk(finish_reason="stop")]
        ev = list(run_stream(ch, stop=["END_OF_TEXT"]))
        text = "".join(e["text"] for e in ev if e["type"] == "delta")
        self.assertEqual(text, "Hello world ")
        self.assertEqual([e["type"] for e in ev][0], "start"); self.assertEqual(ev[-1]["type"], "done")
        self.assertTrue(any(e["type"] == "usage" and e["estimated"] for e in ev))
        h = StreamHandle()
        def gen():
            for i in range(100):
                if i == 3:
                    h.cancel()
                yield StreamChunk(f"w{i} ")
        ev = list(run_stream(gen(), handle=h))
        self.assertEqual(ev[-1]["finish_reason"], "cancelled")
        def bad():
            yield StreamChunk("partial ")
            raise RuntimeError("socket died")
        ev = list(run_stream(bad()))
        self.assertEqual(ev[-1]["type"], "error"); self.assertTrue(ev[-1]["partial"])
        self.assertIn(b"event: delta", to_sse({"type": "delta", "text": "x"}))

    def test_percentile(self):
        self.assertEqual(percentile([1, 2, 3, 4, 5], 50), 3)
        self.assertIsNone(percentile([], 50))
        self.assertAlmostEqual(percentile([10, 20], 95), 19.5)


class StreamingServiceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = StubServer().__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.srv.__exit__()

    def test_service_stream_end_to_end_records_call(self):
        app = make_app(); p = make_user(app)
        add_chat_stack(app, self.srv.url, with_embeddings=False)
        events, meta = app.models.stream(p, [ChatMessage("user", "Count from 1 to 5.")])
        evs = list(events)
        self.assertEqual("".join(e["text"] for e in evs if e["type"] == "delta").strip(), "1 2 3 4 5")
        self.assertEqual(evs[-1]["type"], "done")
        self.assertEqual(meta["model"], "stub-chat")
        self.assertEqual(app.model_monitor.token_usage(tenant_id=p.tenant_id)["calls"], 1)

    def test_stream_before_first_chunk_failover(self):
        app = make_app(); p = make_user(app)
        add_chat_stack(app, "http://127.0.0.1:9", name="dead", priority=1, with_embeddings=False, kind="openai_compatible")
        add_chat_stack(app, self.srv.url, name="live", priority=50, with_embeddings=False)
        events, meta = app.models.stream(p, [ChatMessage("user", "Count from 1 to 5.")])
        self.assertEqual(meta["provider"], "live")
        self.assertTrue(list(events))


class EmbeddingServiceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = StubServer().__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.srv.__exit__()

    def test_embed_via_registered_model_and_missing_model_error(self):
        app = make_app(); p = make_user(app)
        with self.assertRaises(NoModelAvailable):
            app.models.embed(p, ["x"])
        add_chat_stack(app, self.srv.url)
        r = app.models.embed(p, ["hello", "world"])
        self.assertEqual((len(r.vectors), r.dim), (2, 64))
        with self.assertRaises(NoModelAvailable):
            app.models.rerank(p, "q", ["a", "b"])


if __name__ == "__main__":
    unittest.main()
