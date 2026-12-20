"""MOD018 Model Performance Benchmarking, MOD019 Model Latency Monitoring, MOD020 Model Cost Monitoring,
MOD021 Model Token Accounting."""
from __future__ import annotations
import re
import time
from dataclasses import dataclass
from typing import Callable
from ..core.db import Database, now
from ..core.util import estimate_tokens, jdumps
from ..errors import RateLimited


def percentile(values: list[float], pct: float) -> float | None:
    if not values:
        return None
    s = sorted(values)
    k = (len(s) - 1) * pct / 100
    lo, hi = int(k), min(int(k) + 1, len(s) - 1)
    return s[lo] + (s[hi] - s[lo]) * (k - lo)


class ModelMonitor:
    """Writes every model call to `model_calls` and derives latency / cost / token statistics from it."""

    def __init__(self, db: Database, config=None):
        self.db, self.config = db, config

    def record_call(self, *, tenant_id: str | None, user_id: str | None, model: dict | None, provider_id: str | None, task: str,
                    tokens_in: int, tokens_out: int, latency_ms: float, ttft_ms: float | None = None, ok: bool = True, error: str | None = None) -> float:
        cost = 0.0
        if model:
            cost = tokens_in / 1000 * model.get("cost_in_per_1k", 0) + tokens_out / 1000 * model.get("cost_out_per_1k", 0)
        self.db.insert("model_calls", {"tenant_id": tenant_id, "user_id": user_id, "model_id": model["id"] if model else None, "provider_id": provider_id,
                                       "task": task, "tokens_in": tokens_in, "tokens_out": tokens_out, "latency_ms": latency_ms, "ttft_ms": ttft_ms,
                                       "cost": cost, "ok": int(ok), "error": (error or "")[:500] or None, "created_at": now()})
        return cost

    # --- MOD019 latency
    def latency_stats(self, model_id: str, window_s: float = 3600) -> dict:
        rows = self.db.query("SELECT latency_ms,ttft_ms,ok FROM model_calls WHERE model_id=? AND created_at>=?", [model_id, now() - window_s])
        lat = [r["latency_ms"] for r in rows if r["ok"] and r["latency_ms"] is not None]
        ttft = [r["ttft_ms"] for r in rows if r["ok"] and r["ttft_ms"] is not None]
        return {"calls": len(rows), "errors": sum(1 for r in rows if not r["ok"]), "p50_ms": percentile(lat, 50), "p95_ms": percentile(lat, 95),
                "p99_ms": percentile(lat, 99), "avg_ms": sum(lat) / len(lat) if lat else None, "ttft_p50_ms": percentile(ttft, 50),
                "error_rate": (sum(1 for r in rows if not r["ok"]) / len(rows)) if rows else 0.0}

    def slow_models(self, threshold_ms: float, window_s: float = 3600) -> list[dict]:
        out = []
        for m in self.db.query("SELECT DISTINCT model_id FROM model_calls WHERE model_id IS NOT NULL AND created_at>=?", [now() - window_s]):
            s = self.latency_stats(m["model_id"], window_s)
            if s["p95_ms"] and s["p95_ms"] > threshold_ms:
                out.append({"model_id": m["model_id"], **s})
        return out

    # --- MOD020 cost
    def cost_summary(self, tenant_id: str, since: float | None = None, group_by: str = "model_id") -> list[dict]:
        if group_by not in ("model_id", "provider_id", "user_id", "task"):
            raise ValueError("bad group_by")
        return self.db.query(f"SELECT {group_by} k, SUM(cost) cost, SUM(tokens_in) tokens_in, SUM(tokens_out) tokens_out, COUNT(*) calls FROM model_calls "
                             f"WHERE tenant_id=? AND created_at>=? GROUP BY {group_by} ORDER BY cost DESC", [tenant_id, since or 0])

    def check_budget(self, tenant_id: str, window_s: float = 30 * 86400) -> dict:
        """Config `ai.budget.monthly` (currency units) -> {'spent','budget','pct','exceeded'}."""
        spent = float(self.db.scalar("SELECT COALESCE(SUM(cost),0) FROM model_calls WHERE tenant_id=? AND created_at>=?", [tenant_id, now() - window_s], default=0))
        budget = self.config.get("ai.budget.monthly", tenant_id) if self.config else None
        return {"spent": round(spent, 6), "budget": budget, "pct": round(100 * spent / budget, 1) if budget else None,
                "exceeded": bool(budget is not None and spent >= float(budget))}

    def enforce_budget(self, tenant_id: str) -> None:
        b = self.check_budget(tenant_id)
        if b["exceeded"]:
            raise RateLimited("monthly AI budget exhausted", detail=b)

    # --- MOD021 tokens
    def token_usage(self, *, tenant_id: str, user_id: str | None = None, since: float | None = None) -> dict:
        sql, p = "SELECT COALESCE(SUM(tokens_in),0) i, COALESCE(SUM(tokens_out),0) o, COUNT(*) n FROM model_calls WHERE tenant_id=? AND created_at>=?", [tenant_id, since or 0]
        if user_id:
            sql += " AND user_id=?"; p.append(user_id)
        r = self.db.one(sql, p)
        return {"tokens_in": r["i"], "tokens_out": r["o"], "total": r["i"] + r["o"], "calls": r["n"]}

    def check_token_quota(self, tenant_id: str, user_id: str, window_s: float = 86400) -> None:
        if not self.config:
            return
        limit = self.config.get("quota.tokens.user", tenant_id)
        if limit is not None:
            used = self.token_usage(tenant_id=tenant_id, user_id=user_id, since=now() - window_s)["total"]
            if used >= float(limit):
                raise RateLimited("daily token quota reached", detail={"used": used, "limit": limit})


@dataclass
class BenchCase:
    name: str
    prompt: str
    check: Callable[[str], bool]
    system: str = ""
    max_tokens: int = 200


def _contains_all(*needles):
    return lambda out: all(n.lower() in out.lower() for n in needles)


BENCH_SUITES: dict[str, list[BenchCase]] = {
    "basic_qa": [
        BenchCase("capital", "What is the capital city of Kenya? Answer in one word.", _contains_all("nairobi")),
        BenchCase("arith", "What is 17 + 26? Reply with only the number.", lambda o: re.search(r"\b43\b", o) is not None),
        BenchCase("accounting", "In accounting, what does the acronym GAAP stand for?", _contains_all("generally", "accepted", "accounting", "principles")),
        BenchCase("business", "Name the four P's of the classic marketing mix.", _contains_all("product", "price", "place", "promotion")),
    ],
    "instruction_following": [
        BenchCase("three_words", "Reply with exactly three words describing the sea. No punctuation.", lambda o: len(o.split()) == 3),
        BenchCase("uppercase", "Write the word 'hello' in uppercase and nothing else.", lambda o: o.strip().strip('."\'') == "HELLO"),
        BenchCase("list", "List three fruits, one per line, with no numbering.", lambda o: len([l for l in o.strip().splitlines() if l.strip()]) == 3),
    ],
    "json_output": [
        BenchCase("json_obj", 'Return a JSON object with keys "name" (string "SILAS") and "modules" (integer 15). JSON only.',
                  lambda o: __import__("silas.models.normalize", fromlist=["x"]).extract_json(o) == {"name": "SILAS", "modules": 15}),
    ],
    "grounding": [
        BenchCase("context_only", "Using ONLY this context, answer the question.\nContext: The library closes at 8pm on weekdays.\nQuestion: When does the library close on weekdays?",
                  _contains_all("8")),
        BenchCase("abstain", "Using ONLY this context, answer the question. If the context does not contain the answer, reply exactly: NOT FOUND\n"
                  "Context: The library closes at 8pm on weekdays.\nQuestion: What is the cafeteria's phone number?", _contains_all("not found")),
    ],
}


class ModelBenchmarker:
    """MOD018: runs programmatically-checkable suites against a live model and stores score, latency and tokens/s."""

    def __init__(self, db: Database, run_chat: Callable[[str, list, int], tuple[str, int, float]]):
        """run_chat(model_id, [(role, content)...], max_tokens) -> (text, tokens_out, latency_ms)"""
        self.db, self.run_chat = db, run_chat

    def run(self, model_id: str, suite: str = "basic_qa") -> dict:
        cases = BENCH_SUITES.get(suite)
        if not cases:
            raise ValueError(f"unknown suite {suite}; available: {sorted(BENCH_SUITES)}")
        details, passed, lats, tps = [], 0, [], []
        for c in cases:
            msgs = ([("system", c.system)] if c.system else []) + [("user", c.prompt)]
            try:
                text, tout, lat = self.run_chat(model_id, msgs, c.max_tokens)
                try:
                    ok = bool(c.check(text))
                except Exception:
                    ok = False
                lats.append(lat)
                if lat > 0 and tout:
                    tps.append(tout / (lat / 1000))
                details.append({"case": c.name, "passed": ok, "latency_ms": round(lat, 1), "output": text[:200]})
                passed += ok
            except Exception as exc:
                details.append({"case": c.name, "passed": False, "error": f"{type(exc).__name__}: {exc}"})
        score = passed / len(cases)
        avg_lat = sum(lats) / len(lats) if lats else None
        avg_tps = sum(tps) / len(tps) if tps else None
        self.db.insert("model_benchmarks", {"model_id": model_id, "suite": suite, "score": score, "latency_ms": avg_lat, "tokens_per_s": avg_tps,
                                            "detail": jdumps(details), "created_at": now()})
        return {"model_id": model_id, "suite": suite, "score": score, "passed": passed, "total": len(cases), "avg_latency_ms": avg_lat,
                "tokens_per_s": avg_tps, "cases": details}

    def latest_scores(self, model_id: str) -> dict[str, float]:
        out = {}
        for r in self.db.query("SELECT suite,score FROM model_benchmarks WHERE model_id=? ORDER BY created_at ASC", [model_id]):
            out[r["suite"]] = r["score"]
        return out

    def quality_score(self, model_id: str) -> float | None:
        s = self.latest_scores(model_id)
        return sum(s.values()) / len(s) if s else None
