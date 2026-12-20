import { defineService, ensure } from "../../core/service";

/** Token-bucket decision. The caller keeps the bucket state; this service is the pure refill/consume rule (used by the HTTP server and by workers). */
export default defineService<
  {
    bucket: { tokens: number; at: number } | null;
    capacity: number;
    refillPerSec: number;
    cost?: number;
    nowMs: number;
  },
  { allowed: boolean; tokens: number; at: number; retryAfterSec: number }
>(
  { code: "POE-AUTO-022", name: "Apply token-bucket rate limiting", roles: "any" },
  ({ bucket, capacity, refillPerSec, cost = 1, nowMs }) => {
    ensure(
      capacity > 0 && refillPerSec > 0 && cost > 0,
      "capacity, refill rate and cost must be positive",
    );
    ensure(cost <= capacity, "cost exceeds bucket capacity: the request could never be allowed");
    const b = bucket ?? { tokens: capacity, at: nowMs };
    const elapsed = Math.max(0, nowMs - b.at) / 1000; // a clock that moves backwards never adds tokens
    const tokens = Math.min(capacity, b.tokens + elapsed * refillPerSec);
    if (tokens >= cost)
      return { allowed: true, tokens: tokens - cost, at: nowMs, retryAfterSec: 0 };
    return {
      allowed: false,
      tokens,
      at: nowMs,
      retryAfterSec: Math.ceil((cost - tokens) / refillPerSec),
    };
  },
);
