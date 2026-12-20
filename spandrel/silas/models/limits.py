"""MOD026 Model Rate Limiting - per-provider requests/minute and tokens/minute with optional bounded waiting."""
from __future__ import annotations
import threading
import time
from ..core.ratelimit import SlidingWindowLimiter, TokenBucket
from ..errors import RateLimited


class ProviderRateLimiter:
    def __init__(self):
        self._rpm: dict[str, SlidingWindowLimiter] = {}
        self._tpm: dict[str, TokenBucket] = {}
        self._cfg: dict[str, tuple[int, int]] = {}
        self._lock = threading.Lock()

    def configure(self, provider_id: str, rpm: int | None, tpm: int | None) -> None:
        with self._lock:
            self._cfg[provider_id] = (rpm or 0, tpm or 0)
            if rpm:
                self._rpm[provider_id] = SlidingWindowLimiter(rpm, 60)
            else:
                self._rpm.pop(provider_id, None)
            if tpm:
                self._tpm[provider_id] = TokenBucket(tpm, tpm / 60)
            else:
                self._tpm.pop(provider_id, None)

    def acquire(self, provider_id: str, est_tokens: int = 0, *, wait_s: float = 0.0) -> None:
        deadline = time.monotonic() + wait_s
        while True:
            retry = self._try(provider_id, est_tokens)
            if retry is None:
                return
            if time.monotonic() + retry > deadline:
                raise RateLimited(f"provider {provider_id} rate limit reached", detail={"retry_after": round(retry, 2)})
            time.sleep(min(retry, 0.25))

    def _try(self, provider_id: str, est_tokens: int) -> float | None:
        r, t = self._rpm.get(provider_id), self._tpm.get(provider_id)
        if t and est_tokens > t.capacity:
            raise RateLimited("request larger than provider tokens-per-minute capacity", detail={"tokens": est_tokens, "capacity": t.capacity})
        if r:
            ok, retry = r.check(provider_id)
            if not ok:
                return retry
        if t and not t.try_take(est_tokens):
            return t.wait_time(est_tokens)
        return None

    def saturation(self, provider_id: str) -> float:
        """0..1 - how close the provider is to its request limit (used by the load balancer)."""
        r = self._rpm.get(provider_id)
        return 0.0 if not r else 1 - r.remaining(provider_id) / r.limit
