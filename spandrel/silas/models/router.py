"""MOD014 Model Selection Engine, MOD015 Intelligent Model Routing, MOD016 Model Fallback Management,
MOD025 Model Load Balancing, MOD027 Model Provider Failover, MOD031 Model Capability-Based Selection."""
from __future__ import annotations
import re
import threading
import time
from dataclasses import dataclass, field
from typing import Callable, Iterator
from ..core.util import estimate_tokens
from ..errors import ForbiddenPolicy, NoModelAvailable, ProviderError, RateLimited, ValidationError
from .base import ChatMessage, ChatRequest, ChatResponse, StreamChunk
from .context import ContextWindowManager, count_messages

COMPLEX_HINTS = re.compile(r"\b(analy[sz]e|compare|evaluate|derive|prove|step[- ]by[- ]step|explain why|critique|design|architecture|literature review|"
                           r"forecast|reconcile|audit|regression|optimi[sz]e|write (an?|the) (essay|report|proposal))\b", re.I)
CODE_HINTS = re.compile(r"```|\bdef \w+\(|\bSELECT\b.+\bFROM\b|\bfunction\b|\bclass \w+|traceback|stack trace|\bregex\b", re.I | re.S)
MATH_HINTS = re.compile(r"[∑∫√]|\b(integral|derivative|matrix|probability|variance|npv|irr|amortization|compound interest)\b|\d+\s*[\^*/]\s*\d+", re.I)


@dataclass
class Requirements:
    task: str = "chat"
    capabilities: list[str] = field(default_factory=list)
    min_context: int = 0
    classification: str = "internal"
    strategy: str = "auto"            # auto | quality | latency | cost | balanced
    prefer_provider: str | None = None
    prefer_model: str | None = None
    exclude_models: set[str] = field(default_factory=set)


@dataclass
class Candidate:
    model: dict
    provider: dict
    score: float = 0.0
    reasons: list[str] = field(default_factory=list)


def analyse_request(messages: list[ChatMessage], *, json_mode: bool = False) -> dict:
    """MOD015: cheap, deterministic request analysis that drives strategy selection."""
    text = "\n".join(m.content for m in messages if m.role in ("user", "system"))
    last_user = next((m.content for m in reversed(messages) if m.role == "user"), "")
    tokens = estimate_tokens(text)
    complex_hits = len(set(m.group(0).lower() for m in COMPLEX_HINTS.finditer(last_user)))
    signals = {"tokens": tokens, "turns": sum(m.role == "user" for m in messages), "has_images": any(m.images for m in messages),
               "code": bool(CODE_HINTS.search(text)), "math": bool(MATH_HINTS.search(last_user)), "complex_terms": bool(COMPLEX_HINTS.search(last_user)),
               "json": json_mode, "short": len(last_user) < 120}
    score = min(3, 2 * complex_hits if complex_hits < 2 else 3) + (1 if signals["code"] else 0) + (1 if signals["math"] else 0) + (1 if tokens > 3000 else 0) \
        + (1 if signals["turns"] > 8 else 0) + (1 if len(last_user) > 600 else 0) - (1 if signals["short"] and not signals["complex_terms"] else 0)
    signals["complexity"] = "high" if score >= 3 else "medium" if score >= 1 else "low"
    return signals


class ModelRouter:
    def __init__(self, registry, monitor, benchmarker=None, limiter=None, events=None, audit=None):
        self.registry, self.monitor, self.benchmarker, self.limiter, self.events, self.audit = registry, monitor, benchmarker, limiter, events, audit
        self._inflight: dict[str, int] = {}
        self._rr: dict[str, int] = {}
        self._lock = threading.Lock()

    # ---------- MOD031 capability-based filtering + MOD014 selection
    def candidates(self, tenant_id: str, req: Requirements) -> list[Candidate]:
        out: list[Candidate] = []
        providers: dict[str, dict] = {}
        for m in self.registry.list_models(tenant_id, task=req.task, enabled_only=True):
            if m["id"] in req.exclude_models:
                continue
            if any(c not in m["capabilities"] for c in req.capabilities):
                continue
            if m["context_window"] < req.min_context:
                continue
            pid = m["provider_id"]
            prov = providers.get(pid) or providers.setdefault(pid, self.registry.get_provider(pid))
            if not self.registry.provider_available(pid):
                continue
            if not self.registry.policy_allows(prov, req.classification):
                continue
            out.append(Candidate(m, prov))
        return out

    def _score(self, c: Candidate, strategy: str, ref: dict, default_p50: float = 1000.0) -> float:
        m, p = c.model, c.provider
        lat = self.monitor.latency_stats(m["id"])
        quality = self.benchmarker.quality_score(m["id"]) if self.benchmarker else None
        quality = 0.5 if quality is None else quality
        p50 = lat["p50_ms"] if lat["p50_ms"] is not None else default_p50
        cost = m["cost_in_per_1k"] + m["cost_out_per_1k"]
        speed = 1 / (1 + p50 / 1000)
        cheap = 1 / (1 + cost * 100)
        reliability = 1 - min(1.0, lat["error_rate"])
        prio = 1 - min(p["priority"], 100) / 100
        w = {"quality": (0.55, 0.10, 0.05, 0.15, 0.15), "latency": (0.15, 0.55, 0.05, 0.10, 0.15), "cost": (0.15, 0.10, 0.55, 0.10, 0.10),
             "balanced": (0.30, 0.25, 0.20, 0.10, 0.15)}[strategy]
        score = w[0] * quality + w[1] * speed + w[2] * cheap + w[3] * reliability + w[4] * prio
        if m["context_window"] < ref.get("tokens", 0) * 1.2:
            score -= 0.5
        c.reasons = [f"q={quality:.2f}", f"p50={p50:.0f}ms", f"cost={cost:.4f}", f"rel={reliability:.2f}", f"prio={p['priority']}"]
        return score

    def choose_strategy(self, req: Requirements, signals: dict) -> str:
        if req.strategy != "auto":
            return req.strategy
        if signals["complexity"] == "high" or signals["code"] or signals["math"]:
            return "quality"
        if signals["complexity"] == "low" and signals["tokens"] < 800:
            return "latency"
        return "balanced"

    def rank(self, tenant_id: str, req: Requirements, messages: list[ChatMessage], *, json_mode: bool = False) -> tuple[list[Candidate], dict]:
        signals = analyse_request(messages, json_mode=json_mode)
        req = Requirements(**{**req.__dict__})
        if signals["has_images"] and "vision" not in req.capabilities:
            req.capabilities = req.capabilities + ["vision"]
        if json_mode and req.task == "chat":
            pass   # json is satisfied via prompt optimisation on any model
        req.min_context = max(req.min_context, 0)
        cands = self.candidates(tenant_id, req)
        if not cands:
            return [], {**signals, "strategy": None}
        strategy = self.choose_strategy(req, signals)
        known = sorted(v for v in (self.monitor.latency_stats(c.model["id"])["p50_ms"] for c in cands) if v is not None)
        default_p50 = known[len(known) // 2] if known else 1000.0      # cold-start: unmeasured models look like the median, so they get traffic
        for c in cands:
            c.score = self._score(c, strategy, signals, default_p50)
            if req.prefer_model and (c.model["id"] == req.prefer_model or c.model["model_name"] == req.prefer_model):
                c.score += 1.0
                c.reasons.append("preferred model")
            if req.prefer_provider and c.provider["id"] == req.prefer_provider:
                c.score += 0.5
                c.reasons.append("preferred provider")
        cands.sort(key=lambda c: -c.score)
        cands = self._balance(cands)
        return cands, {**signals, "strategy": strategy}

    def select(self, tenant_id: str, req: Requirements, messages: list[ChatMessage], **kw) -> Candidate:
        cands, info = self.rank(tenant_id, req, messages, **kw)
        if not cands:
            raise NoModelAvailable("no registered model satisfies the request (task, capabilities, data policy and availability)",
                                   detail={"task": req.task, "capabilities": req.capabilities, "classification": req.classification})
        return cands[0]

    # ---------- MOD025 load balancing
    def _balance(self, cands: list[Candidate], band: float = 0.03) -> list[Candidate]:
        """Within a score band, order by (saturation, in-flight, round-robin) so equal models share load."""
        if len(cands) < 2:
            return cands
        top = cands[0].score
        tied = [c for c in cands if top - c.score <= band]
        rest = [c for c in cands if top - c.score > band]
        key = ",".join(sorted(c.model["id"] for c in tied))
        with self._lock:
            self._rr[key] = self._rr.get(key, -1) + 1
            offset = self._rr[key]
            tied.sort(key=lambda c: (round((self.limiter.saturation(c.provider["id"]) if self.limiter else 0), 1), self._inflight.get(c.model["id"], 0)))
            if len({(round(self.limiter.saturation(c.provider['id']) if self.limiter else 0, 1), self._inflight.get(c.model['id'], 0)) for c in tied}) == 1:
                k = offset % len(tied)
                tied = tied[k:] + tied[:k]
        return tied + rest

    def _enter(self, mid):
        with self._lock:
            self._inflight[mid] = self._inflight.get(mid, 0) + 1

    def _exit(self, mid):
        with self._lock:
            self._inflight[mid] = max(0, self._inflight.get(mid, 1) - 1)

    def inflight(self) -> dict[str, int]:
        with self._lock:
            return dict(self._inflight)

    # ---------- MOD016 fallback + MOD027 provider failover
    def execute(self, tenant_id: str, req: Requirements, messages: list[ChatMessage], build_request: Callable[[Candidate, list[ChatMessage]], ChatRequest],
                *, user_id: str | None = None, max_attempts: int = 3, retries_per_model: int = 1, json_mode: bool = False,
                validate: Callable[[ChatResponse], list[str]] | None = None) -> tuple[ChatResponse, Candidate, dict]:
        cands, info = self.rank(tenant_id, req, messages, json_mode=json_mode)
        if not cands:
            raise NoModelAvailable("no model available for this request",
                                   detail={"task": req.task, "capabilities": req.capabilities, "classification": req.classification})
        attempts, errors = [], []
        failed_providers: set[str] = set()
        for cand in cands:
            if len(attempts) >= max_attempts:
                break
            pid = cand.provider["id"]
            if pid in failed_providers or not self.registry.breaker(pid).allow():
                continue
            for retry in range(retries_per_model + 1):
                chat_req = build_request(cand, messages)
                est = count_messages(chat_req.messages) + chat_req.max_tokens
                try:
                    if self.limiter:
                        self.limiter.acquire(pid, est)
                except RateLimited as exc:
                    errors.append({"model": cand.model["model_name"], "error": str(exc), "kind": "rate_limited"})
                    break
                self._enter(cand.model["id"])
                t0 = time.perf_counter()
                try:
                    resp = self.registry.adapter(pid).chat(chat_req)
                    self._exit(cand.model["id"])
                except ProviderError as exc:
                    self._exit(cand.model["id"])
                    lat = (time.perf_counter() - t0) * 1000
                    self.monitor.record_call(tenant_id=tenant_id, user_id=user_id, model=cand.model, provider_id=pid, task=req.task, tokens_in=0,
                                             tokens_out=0, latency_ms=lat, ok=False, error=str(exc))
                    attempts.append({"model": cand.model["model_name"], "ok": False})
                    errors.append({"model": cand.model["model_name"], "error": str(exc), "retryable": exc.retryable})
                    if exc.retryable and retry < retries_per_model:
                        time.sleep(min(0.1 * (2 ** retry), 1.0))
                        continue
                    self.registry.breaker(pid).failure()
                    if exc.retryable:
                        failed_providers.add(pid)
                        if self.events:
                            self.events.publish("model.failover", {"provider": pid, "model": cand.model["model_name"], "error": str(exc)[:200]}, tenant_id=tenant_id)
                    break
                except Exception as exc:   # adapter bug / dependency missing: skip this model, keep serving
                    self._exit(cand.model["id"])
                    errors.append({"model": cand.model["model_name"], "error": f"{type(exc).__name__}: {exc}"})
                    attempts.append({"model": cand.model["model_name"], "ok": False})
                    break
                self.registry.breaker(pid).success()
                self.monitor.record_call(tenant_id=tenant_id, user_id=user_id, model=cand.model, provider_id=pid, task=req.task, tokens_in=resp.usage.tokens_in,
                                         tokens_out=resp.usage.tokens_out, latency_ms=resp.latency_ms or (time.perf_counter() - t0) * 1000, ok=True)
                problems = validate(resp) if validate else []
                if problems:
                    attempts.append({"model": cand.model["model_name"], "ok": False, "invalid": problems})
                    errors.append({"model": cand.model["model_name"], "error": "invalid response: " + "; ".join(problems), "kind": "validation"})
                    break
                attempts.append({"model": cand.model["model_name"], "ok": True})
                return resp, cand, {**info, "attempts": attempts, "fallbacks": len(attempts) - 1, "errors": errors}
        raise NoModelAvailable("all candidate models failed", detail={"errors": errors[-6:], "attempts": attempts})

    def stream(self, tenant_id: str, req: Requirements, messages: list[ChatMessage], build_request: Callable[[Candidate, list[ChatMessage]], ChatRequest],
               *, json_mode: bool = False) -> tuple[Iterator[StreamChunk], Candidate, dict]:
        """Streaming failover is limited to *before the first chunk*: once tokens reach the user we never switch models."""
        cands, info = self.rank(tenant_id, req, messages, json_mode=json_mode)
        if not cands:
            raise NoModelAvailable("no model available for this request", detail={"task": req.task})
        errors = []
        for cand in cands:
            pid = cand.provider["id"]
            if not self.registry.breaker(pid).allow() or "stream" not in cand.model["capabilities"]:
                continue
            chat_req = build_request(cand, messages)
            try:
                if self.limiter:
                    self.limiter.acquire(pid, count_messages(chat_req.messages) + chat_req.max_tokens)
                it = iter(self.registry.adapter(pid).stream(chat_req))
                first = next(it)
            except StopIteration:
                first = None
                it = iter(())
            except (ProviderError, RateLimited) as exc:
                errors.append({"model": cand.model["model_name"], "error": str(exc)})
                if isinstance(exc, ProviderError) and exc.retryable:
                    self.registry.breaker(pid).failure()
                continue
            except Exception as exc:
                errors.append({"model": cand.model["model_name"], "error": f"{type(exc).__name__}: {exc}"})
                continue

            def gen(first=first, it=it, cand=cand):
                self._enter(cand.model["id"])
                try:
                    if first is not None:
                        yield first
                    yield from it
                finally:
                    self._exit(cand.model["id"])
            return gen(), cand, {**info, "errors": errors}
        raise NoModelAvailable("no streaming-capable model could be reached", detail={"errors": errors[-6:]})
