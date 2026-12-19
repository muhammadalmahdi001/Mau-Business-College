// Token-bucket rate limiter (used by the gateway AND explained/simulated by AUT-114).
export class Bucket {
  constructor(capacity, refillPerSec, now = Date.now) {
    Object.assign(this, { capacity, refillPerSec, now });
    this.m = new Map();
  }
  take(key, cost = 1) {
    const t = this.now();
    let b = this.m.get(key);
    if (!b) {
      b = { tokens: this.capacity, at: t };
      this.m.set(key, b);
    }
    b.tokens = Math.min(this.capacity, b.tokens + ((t - b.at) / 1000) * this.refillPerSec);
    b.at = t;
    if (b.tokens >= cost) {
      b.tokens -= cost;
      return { ok: true, remaining: Math.floor(b.tokens), retryAfterSec: 0 };
    }
    return {
      ok: false,
      remaining: 0,
      retryAfterSec: Math.ceil((cost - b.tokens) / this.refillPerSec),
    };
  }
}
