"""Sliding-window and token-bucket rate limiters (shared by the request gateway SIL007 and MOD026)."""
from __future__ import annotations
import threading, time
from collections import defaultdict, deque


class SlidingWindowLimiter:
    def __init__(self, limit: int, window_s: float, clock=time.monotonic):
        self.limit, self.window, self.clock = limit, window_s, clock
        self._hits: dict[str, deque] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str, cost: int = 1) -> tuple[bool, float]:
        """Returns (allowed, retry_after_seconds)."""
        t = self.clock()
        with self._lock:
            q = self._hits[key]
            while q and q[0] <= t - self.window:
                q.popleft()
            if len(q) + cost > self.limit:
                return False, max(0.0, q[0] + self.window - t) if q else self.window
            for _ in range(cost):
                q.append(t)
            return True, 0.0

    def remaining(self, key: str) -> int:
        t = self.clock()
        with self._lock:
            q = self._hits[key]
            while q and q[0] <= t - self.window:
                q.popleft()
            return max(0, self.limit - len(q))


class TokenBucket:
    """Token bucket supporting weighted costs (used for tokens-per-minute provider limits)."""

    def __init__(self, capacity: float, refill_per_s: float, clock=time.monotonic):
        self.capacity, self.rate, self.clock = capacity, refill_per_s, clock
        self._tokens, self._last = capacity, clock()
        self._lock = threading.Lock()

    def _refill(self):
        t = self.clock()
        self._tokens = min(self.capacity, self._tokens + (t - self._last) * self.rate)
        self._last = t

    def try_take(self, cost: float = 1.0) -> bool:
        with self._lock:
            self._refill()
            if cost > self._tokens:
                return False
            self._tokens -= cost
            return True

    def wait_time(self, cost: float = 1.0) -> float:
        with self._lock:
            self._refill()
            return 0.0 if cost <= self._tokens else (cost - self._tokens) / self.rate if self.rate else float("inf")
