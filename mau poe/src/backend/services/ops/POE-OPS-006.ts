import { defineService } from "../../core/service";
/** Token-bucket step function (state passed in/out so it works with any shared store such as Redis). */
export default defineService<
  {
    state: { tokens: number; updatedAtMs: number } | null;
    capacity: number;
    refillPerSec: number;
    cost?: number;
  },
  { allowed: boolean; state: { tokens: number; updatedAtMs: number }; retryAfterSec: number }
>(
  { code: "POE-OPS-006", name: "Apply rate limits to sensitive endpoints", roles: "any" },
  ({ state, capacity, refillPerSec, cost = 1 }, ctx) => {
    const now = ctx.now().getTime();
    const prev = state ?? { tokens: capacity, updatedAtMs: now };
    const tokens = Math.min(
      capacity,
      prev.tokens + ((now - prev.updatedAtMs) / 1000) * refillPerSec,
    );
    if (tokens >= cost)
      return {
        allowed: true,
        state: { tokens: tokens - cost, updatedAtMs: now },
        retryAfterSec: 0,
      };
    return {
      allowed: false,
      state: { tokens, updatedAtMs: now },
      retryAfterSec: Math.ceil((cost - tokens) / refillPerSec),
    };
  },
);
