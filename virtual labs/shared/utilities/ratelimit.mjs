// Fixed-window limiter keyed by string; small, in-memory, injectable clock.
export class RateLimiter {
  constructor({ limit = 60, windowMs = 60000, now = () => Date.now() } = {}) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now;
    this.hits = new Map();
  }
  take(key) {
    const t = this.now();
    let e = this.hits.get(key);
    if (!e || t >= e.reset) {
      e = { n: 0, reset: t + this.windowMs };
      this.hits.set(key, e);
      if (this.hits.size > 20000)
        for (const [k, v] of this.hits) if (t >= v.reset) this.hits.delete(k);
    }
    e.n++;
    return e.n <= this.limit
      ? { ok: true, remaining: this.limit - e.n }
      : { ok: false, retryAfterSec: Math.max(1, Math.ceil((e.reset - t) / 1000)) };
  }
}
