"""Model service facade: the single entry point other modules (chat, knowledge, agents, ...) use to talk to any model.

Implements MOD030 Model Provider Comparison Engine and MOD035 Model Integration Testing on top of the registry/router.
"""
from __future__ import annotations
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from typing import Iterator

from ..core.security import Principal
from ..core.util import estimate_tokens
from ..errors import ForbiddenPolicy, NoModelAvailable, NotFound, ProviderError, ValidationError
from .base import ChatMessage, ChatRequest, ChatResponse, EmbeddingResponse
from .batch import BatchProcessor
from .context import ContextWindowManager
from .monitoring import ModelBenchmarker, ModelMonitor
from .normalize import extract_json, normalize_text, validate_response
from .prompts import PromptOptimizer
from .registry import ModelRegistry
from .router import Candidate, ModelRouter, Requirements
from .streaming import StreamHandle, StreamResult, run_stream


@dataclass
class ModelResult:
    text: str
    model: str
    model_id: str
    provider: str
    provider_id: str
    tokens_in: int
    tokens_out: int
    cost: float
    latency_ms: float
    finish_reason: str
    routing: dict = field(default_factory=dict)
    validation: dict = field(default_factory=dict)
    parsed: object = None
    normalization: dict = field(default_factory=dict)
    context: dict = field(default_factory=dict)

    def to_dict(self) -> dict:
        return dict(self.__dict__)


def _similarity(a: str, b: str) -> float:
    ta, tb = set(a.lower().split()), set(b.lower().split())
    return len(ta & tb) / len(ta | tb) if ta | tb else 1.0


class ModelService:
    def __init__(self, registry: ModelRegistry, router: ModelRouter, monitor: ModelMonitor, benchmarker: ModelBenchmarker,
                 optimizer: PromptOptimizer | None = None, ctx: ContextWindowManager | None = None, audit=None, meter=None):
        self.registry, self.router, self.monitor, self.benchmarker = registry, router, monitor, benchmarker
        self.optimizer, self.ctx, self.audit, self.meter = optimizer or PromptOptimizer(), ctx or ContextWindowManager(), audit, meter
        self.batch = BatchProcessor()

    def list_available_models(self, tenant_id: str | None = None, task: str | None = None) -> list[dict]:
        return self.registry.list_available_models(tenant_id, task)

    # ---------- request building shared by chat and stream
    def _builder(self, *, temperature, max_tokens, json_mode, stop, extra_instruction, ctx_report: dict, summarizer=None):
        def build(cand: Candidate, messages: list[ChatMessage]) -> ChatRequest:
            m = cand.model
            out_cap = min(max_tokens, m["max_output"])
            fit = self.ctx.fit(messages, context_window=m["context_window"], reserve_output=out_cap, summarizer=summarizer)
            ctx_report.update({"dropped": fit.dropped, "truncated": fit.truncated, "summarized": fit.summarized, "tokens": fit.tokens, "budget": fit.budget})
            req = ChatRequest(fit.messages, m["model_name"], temperature, out_cap, stop=list(stop or []), json_mode=json_mode,
                              timeout_s=float(cand.provider["options"].get("timeout_s", 120)), extra=dict(m["params"].get("request_extra", {})))
            return self.optimizer.optimize(req, supports_json_mode="json_mode" in m["capabilities"], extra_instruction=extra_instruction)
        return build

    def chat(self, principal: Principal, messages: list[ChatMessage], *, task: str = "chat", capabilities: list[str] | None = None,
             classification: str = "internal", strategy: str = "auto", prefer_model: str | None = None, temperature: float = 0.2,
             max_tokens: int = 1024, json_mode: bool = False, json_schema: dict | None = None, stop: list[str] | None = None,
             extra_instruction: str = "", summarizer=None, max_attempts: int = 3, enforce_limits: bool = True, require_valid: bool = True) -> ModelResult:
        if not messages:
            raise ValidationError("messages required")
        if enforce_limits:
            self.monitor.enforce_budget(principal.tenant_id)
            self.monitor.check_token_quota(principal.tenant_id, principal.user_id)
        ctx_report: dict = {}
        req = Requirements(task=task, capabilities=capabilities or [], classification=classification, strategy=strategy, prefer_model=prefer_model)
        build = self._builder(temperature=temperature, max_tokens=max_tokens, json_mode=json_mode or bool(json_schema), stop=stop,
                              extra_instruction=extra_instruction, ctx_report=ctx_report, summarizer=summarizer)
        reports: dict[int, tuple] = {}

        def validate(resp: ChatResponse) -> list[str]:
            clean, info = normalize_text(resp.text)
            rep = validate_response(clean, finish_reason=resp.finish_reason, expect_json=json_mode, json_schema=json_schema)
            reports[id(resp)] = (clean, info, rep)
            return rep.issues if require_valid else []

        resp, cand, routing = self.router.execute(principal.tenant_id, req, messages, build, user_id=principal.user_id, max_attempts=max_attempts,
                                                  json_mode=json_mode or bool(json_schema), validate=validate)
        clean, info, rep = reports[id(resp)]
        cost = resp.usage.tokens_in / 1000 * cand.model["cost_in_per_1k"] + resp.usage.tokens_out / 1000 * cand.model["cost_out_per_1k"]
        if self.meter:
            self.meter.record("tokens.in", resp.usage.tokens_in, tenant_id=principal.tenant_id, user_id=principal.user_id, dimension=cand.model["model_name"])
            self.meter.record("tokens.out", resp.usage.tokens_out, tenant_id=principal.tenant_id, user_id=principal.user_id, dimension=cand.model["model_name"])
        return ModelResult(clean, cand.model["model_name"], cand.model["id"], cand.provider["name"], cand.provider["id"], resp.usage.tokens_in,
                           resp.usage.tokens_out, cost, resp.latency_ms, resp.finish_reason, routing,
                           {"ok": rep.ok, "issues": rep.issues, "warnings": rep.warnings}, rep.parsed, info, ctx_report)

    def stream(self, principal: Principal, messages: list[ChatMessage], *, handle: StreamHandle | None = None, task: str = "chat",
               capabilities: list[str] | None = None, classification: str = "internal", strategy: str = "auto", prefer_model: str | None = None,
               temperature: float = 0.2, max_tokens: int = 1024, stop: list[str] | None = None, extra_instruction: str = "", summarizer=None,
               result: StreamResult | None = None) -> tuple[Iterator[dict], dict]:
        self.monitor.enforce_budget(principal.tenant_id)
        self.monitor.check_token_quota(principal.tenant_id, principal.user_id)
        ctx_report: dict = {}
        req = Requirements(task=task, capabilities=capabilities or [], classification=classification, strategy=strategy, prefer_model=prefer_model)
        build = self._builder(temperature=temperature, max_tokens=max_tokens, json_mode=False, stop=stop, extra_instruction=extra_instruction,
                              ctx_report=ctx_report, summarizer=summarizer)
        chunks, cand, routing = self.router.stream(principal.tenant_id, req, messages, build)
        res = result or StreamResult()
        hint = ctx_report.get("tokens", 0)
        prof_stop = list(stop or []) + list(self.optimizer.profile(cand.model["model_name"]).stop)
        meta = {"model": cand.model["model_name"], "model_id": cand.model["id"], "provider": cand.provider["name"], "routing": routing, "context": ctx_report}

        def events():
            for ev in run_stream(chunks, stop=prof_stop, handle=handle, prompt_tokens_hint=hint, result=res):
                yield ev
            self.monitor.record_call(tenant_id=principal.tenant_id, user_id=principal.user_id, model=cand.model, provider_id=cand.provider["id"], task=task,
                                     tokens_in=res.usage.tokens_in, tokens_out=res.usage.tokens_out, latency_ms=res.latency_ms, ttft_ms=res.ttft_ms,
                                     ok=res.error is None, error=res.error)
        return events(), meta

    # ---------- embeddings / rerank
    def embed(self, principal: Principal, texts: list[str], *, classification: str = "internal", model_id: str | None = None) -> EmbeddingResponse:
        if not texts:
            return EmbeddingResponse([], "", "")
        req = Requirements(task="embedding", capabilities=["embeddings"], classification=classification, prefer_model=model_id)
        cands, _ = self.router.rank(principal.tenant_id, req, [])
        errors = []
        for c in cands:
            pid = c.provider["id"]
            try:
                t0 = time.perf_counter()
                resp = self.registry.adapter(pid).embed(texts, c.model["model_name"])
                self.registry.breaker(pid).success()
                self.monitor.record_call(tenant_id=principal.tenant_id, user_id=principal.user_id, model=c.model, provider_id=pid, task="embedding",
                                         tokens_in=resp.usage.tokens_in or sum(estimate_tokens(t) for t in texts), tokens_out=0, latency_ms=(time.perf_counter() - t0) * 1000)
                resp.model = c.model["id"]
                return resp
            except Exception as exc:
                errors.append({"model": c.model["model_name"], "error": f"{type(exc).__name__}: {exc}"})
                if isinstance(exc, ProviderError) and exc.retryable:
                    self.registry.breaker(pid).failure()
        raise NoModelAvailable("no embedding model available", detail={"errors": errors})

    def rerank(self, principal: Principal, query: str, docs: list[str], *, classification: str = "internal") -> list[float]:
        req = Requirements(task="rerank", capabilities=["rerank"], classification=classification)
        cands, _ = self.router.rank(principal.tenant_id, req, [])
        for c in cands:
            try:
                return self.registry.adapter(c.provider["id"]).rerank(query, docs, c.model["model_name"])
            except Exception:
                continue
        raise NoModelAvailable("no rerank model available")

    # ---------- MOD030 provider comparison
    def compare(self, principal: Principal, prompt: str, model_ids: list[str], *, max_tokens: int = 300, system: str = "", reference: str | None = None) -> dict:
        if len(model_ids) < 2:
            raise ValidationError("provide at least two model ids")
        msgs = ([ChatMessage("system", system)] if system else []) + [ChatMessage("user", prompt)]

        def one(mid: str) -> dict:
            m = self.registry.get_model(mid)
            if m["tenant_id"] != principal.tenant_id:
                raise NotFound("model not found")
            cand = Candidate(m, self.registry.get_provider(m["provider_id"]))
            req = self.optimizer.optimize(ChatRequest(msgs, m["model_name"], 0.0, min(max_tokens, m["max_output"])), supports_json_mode="json_mode" in m["capabilities"])
            t0 = time.perf_counter()
            try:
                r = self.registry.adapter(m["provider_id"]).chat(req)
                clean, _ = normalize_text(r.text)
                rep = validate_response(clean, finish_reason=r.finish_reason)
                cost = r.usage.tokens_in / 1000 * m["cost_in_per_1k"] + r.usage.tokens_out / 1000 * m["cost_out_per_1k"]
                self.monitor.record_call(tenant_id=principal.tenant_id, user_id=principal.user_id, model=m, provider_id=m["provider_id"], task="compare",
                                         tokens_in=r.usage.tokens_in, tokens_out=r.usage.tokens_out, latency_ms=r.latency_ms)
                return {"model_id": mid, "model": m["model_name"], "provider": cand.provider["name"], "ok": True, "text": clean, "latency_ms": round(r.latency_ms, 1),
                        "tokens_in": r.usage.tokens_in, "tokens_out": r.usage.tokens_out, "cost": cost, "valid": rep.ok, "issues": rep.issues,
                        "similarity_to_reference": round(_similarity(clean, reference), 3) if reference else None}
            except Exception as exc:
                return {"model_id": mid, "model": m["model_name"], "provider": cand.provider["name"], "ok": False, "error": f"{type(exc).__name__}: {exc}",
                        "latency_ms": round((time.perf_counter() - t0) * 1000, 1)}

        with ThreadPoolExecutor(max_workers=min(len(model_ids), 6)) as pool:
            results = list(pool.map(one, model_ids))
        ok = [r for r in results if r["ok"]]
        texts = [r["text"] for r in ok]
        for r in ok:   # agreement = mean similarity to the other answers
            others = [t for t in texts if t is not r["text"]]
            r["agreement"] = round(sum(_similarity(r["text"], t) for t in others) / len(others), 3) if others else None
        summary = {"fastest": min(ok, key=lambda r: r["latency_ms"])["model"] if ok else None,
                   "cheapest": min(ok, key=lambda r: r["cost"])["model"] if ok else None,
                   "most_agreeing": max((r for r in ok if r["agreement"] is not None), key=lambda r: r["agreement"], default={}).get("model")}
        if reference:
            summary["closest_to_reference"] = max(ok, key=lambda r: r["similarity_to_reference"])["model"] if ok else None
        return {"prompt": prompt, "results": results, "summary": summary}

    # ---------- MOD035 integration testing
    def integration_test(self, principal: Principal, model_id: str) -> dict:
        """Live conformance run against a registered model: health, chat, stream, JSON mode, embeddings, long-context probe."""
        m = self.registry.get_model(model_id)
        if m["tenant_id"] != principal.tenant_id:
            raise NotFound("model not found")
        ad = self.registry.adapter(m["provider_id"])
        checks: list[dict] = []

        def check(name, fn):
            t0 = time.perf_counter()
            try:
                detail = fn() or {}
                checks.append({"check": name, "passed": True, "ms": round((time.perf_counter() - t0) * 1000, 1), **detail})
            except Exception as exc:
                checks.append({"check": name, "passed": False, "ms": round((time.perf_counter() - t0) * 1000, 1), "error": f"{type(exc).__name__}: {exc}"})

        def mk(prompt, **kw):
            return self.optimizer.optimize(ChatRequest([ChatMessage("user", prompt)], m["model_name"], 0.0, kw.pop("max_tokens", 64), **kw),
                                           supports_json_mode="json_mode" in m["capabilities"])

        def t_health():
            h = ad.health()
            if h["status"] == "unhealthy":
                raise ProviderError(h.get("error", "unhealthy"))
            return {"status": h["status"]}

        def t_chat():
            r = ad.chat(mk("Reply with the single word: pong"))
            if not r.text.strip():
                raise ValueError("empty completion")
            return {"sample": r.text.strip()[:60], "tokens_in": r.usage.tokens_in, "tokens_out": r.usage.tokens_out}

        def t_stream():
            chunks = list(ad.stream(mk("Count from 1 to 5.")))
            text = "".join(c.delta for c in chunks)
            if not text.strip():
                raise ValueError("stream produced no text")
            return {"chunks": len(chunks)}

        def t_json():
            r = ad.chat(mk('Return the JSON object {"ok": true} and nothing else.', json_mode=True, max_tokens=40))
            v = extract_json(normalize_text(r.text)[0])
            if not isinstance(v, dict):
                raise ValueError("not a JSON object")

        def t_embed():
            r = ad.embed(["integration test sentence", "another sentence"], m["model_name"])
            if len(r.vectors) != 2 or not r.dim:
                raise ValueError("bad embedding shape")
            return {"dim": r.dim}

        def t_ctx():
            probe = "The access code is 7314. " + ("Filler sentence for context probing. " * max(1, min(m["context_window"] // 40, 300)))
            r = ad.chat(mk(probe + "\nWhat is the access code? Reply with digits only.", max_tokens=16))
            if "7314" not in r.text:
                raise ValueError("model lost information from long prompt")

        check("health", t_health)
        if m["task"] == "embedding":
            check("embeddings", t_embed)
        elif m["task"] == "chat":
            check("chat", t_chat)
            if "stream" in m["capabilities"]:
                check("stream", t_stream)
            check("json_mode", t_json)
            check("long_context", t_ctx)
        passed = sum(c["passed"] for c in checks)
        if self.audit:
            self.audit.record("model.integration_test", actor=principal.user_id, tenant_id=principal.tenant_id, target=model_id, outcome="ok" if passed == len(checks) else "failed")
        return {"model_id": model_id, "model": m["model_name"], "passed": passed, "total": len(checks), "ok": passed == len(checks), "checks": checks}
