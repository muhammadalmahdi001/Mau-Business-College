"""MOD024 Model Batch Processing - ordered, concurrent, fault-isolated batches for chat and embedding workloads."""
from __future__ import annotations
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Any, Callable
from ..core.util import estimate_tokens


@dataclass
class BatchItemResult:
    index: int
    ok: bool
    value: Any = None
    error: str | None = None
    attempts: int = 1
    duration_ms: float = 0.0


class BatchProcessor:
    def __init__(self, concurrency: int = 4, retries: int = 1, backoff_s: float = 0.2):
        self.concurrency, self.retries, self.backoff = max(1, concurrency), retries, backoff_s

    def map(self, items: list, fn: Callable[[Any], Any], *, on_progress: Callable[[int, int], None] | None = None) -> list[BatchItemResult]:
        results: list[BatchItemResult | None] = [None] * len(items)
        done = 0

        def work(i: int) -> BatchItemResult:
            t0 = time.perf_counter()
            last = None
            for attempt in range(1, self.retries + 2):
                try:
                    return BatchItemResult(i, True, fn(items[i]), None, attempt, (time.perf_counter() - t0) * 1000)
                except Exception as exc:
                    last = f"{type(exc).__name__}: {exc}"
                    if attempt <= self.retries:
                        time.sleep(self.backoff * attempt)
            return BatchItemResult(i, False, None, last, self.retries + 1, (time.perf_counter() - t0) * 1000)

        with ThreadPoolExecutor(max_workers=self.concurrency) as pool:
            for r in pool.map(work, range(len(items))):
                results[r.index] = r
                done += 1
                if on_progress:
                    on_progress(done, len(items))
        return results  # type: ignore[return-value]

    @staticmethod
    def split_for_embedding(texts: list[str], *, max_items: int = 64, max_tokens: int = 8000) -> list[list[int]]:
        """Group text indices into provider-friendly batches by item count and token budget (order preserved)."""
        batches, cur, cur_tok = [], [], 0
        for i, t in enumerate(texts):
            tok = estimate_tokens(t)
            if cur and (len(cur) >= max_items or cur_tok + tok > max_tokens):
                batches.append(cur)
                cur, cur_tok = [], 0
            cur.append(i)
            cur_tok += tok
        if cur:
            batches.append(cur)
        return batches

    def embed_all(self, texts: list[str], embed_fn: Callable[[list[str]], list[list[float]]], **split_kw) -> list[list[float]]:
        batches = self.split_for_embedding(texts, **split_kw)
        res = self.map(batches, lambda idxs: embed_fn([texts[i] for i in idxs]))
        out: list[list[float] | None] = [None] * len(texts)
        for idxs, r in zip(batches, res):
            if not r.ok:
                raise RuntimeError(f"embedding batch failed: {r.error}")
            for i, v in zip(idxs, r.value):
                out[i] = v
        return out  # type: ignore[return-value]
