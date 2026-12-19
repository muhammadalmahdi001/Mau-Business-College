// @ts-check
// INT-165 (PRD-SEC-02): a rate limiter whose counters live in the integration database, so two gateways that share one database
// file enforce one limit between them. Same interface as RateLimiter (take(key) -> {ok, remaining} | {ok:false, retryAfterSec}).
// Fixed window; each take() is one IMMEDIATE transaction, so concurrent gateways cannot double-count. Selected with MAU_RATE_STORE=sqlite.
import { RateLimiter } from "../../shared/utilities/ratelimit.mjs";
export class SqliteRateLimiter {
  constructor({ store, bucket, limit = 60, windowMs = 60000, now = () => Date.now() }) {
    this.s = store;
    this.bucket = bucket;
    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now;
    this.purgeAt = 0;
  }
  take(key) {
    const t = this.now();
    const n = this.s.tx(() => {
      const row = this.s.get(
        "SELECT window_start, n FROM rate_windows WHERE bucket=? AND key=?",
        this.bucket,
        key,
      );
      if (!row || t >= row.window_start + this.windowMs) {
        this.s.run(
          "INSERT INTO rate_windows(bucket,key,window_start,n) VALUES (?,?,?,1) ON CONFLICT(bucket,key) DO UPDATE SET window_start=excluded.window_start, n=1",
          this.bucket,
          key,
          t,
        );
        return { n: 1, start: t };
      }
      this.s.run("UPDATE rate_windows SET n=n+1 WHERE bucket=? AND key=?", this.bucket, key);
      return { n: row.n + 1, start: row.window_start };
    });
    if (t >= this.purgeAt) {
      this.purgeAt = t + 60000;
      this.s.run("DELETE FROM rate_windows WHERE window_start < ?", t - this.windowMs * 2);
    }
    return n.n <= this.limit
      ? { ok: true, remaining: this.limit - n.n }
      : { ok: false, retryAfterSec: Math.max(1, Math.ceil((n.start + this.windowMs - t) / 1000)) };
  }
}
/** One factory for every limiter in the gateway: in-memory (default) or shared through the database. */
export function makeLimiter(cfg, store, bucket, limit, extra = {}) {
  return cfg.rateStore === "sqlite"
    ? new SqliteRateLimiter({ store, bucket, limit, ...extra })
    : new RateLimiter({ limit, ...extra });
}
