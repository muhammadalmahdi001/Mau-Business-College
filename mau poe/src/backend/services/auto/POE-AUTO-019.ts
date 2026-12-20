import { defineService, ensure, needRt, PoeError } from "../../core/service";

export type BreakerState = "closed" | "open" | "half_open";
export interface Breaker {
  state: BreakerState;
  failures: Array<number>;
  openedAt?: number;
  cooldownMs: number;
  consecutiveOpens: number;
  lastError?: string;
}
export interface BreakerConfig {
  failureThreshold: number;
  windowMs: number;
  baseCooldownMs: number;
  maxCooldownMs: number;
}
export const DEFAULT_BREAKER: BreakerConfig = {
  failureThreshold: 5,
  windowMs: 60_000,
  baseCooldownMs: 30_000,
  maxCooldownMs: 15 * 60_000,
};

/** Pure state machine. closed -> open after N failures in the window; open -> half_open after the cooldown (one trial call); trial success closes it, trial failure re-opens with a doubled cooldown (capped). */
export function step(
  b: Breaker | null,
  ev: { type: "success" } | { type: "failure"; error?: string } | { type: "check" },
  nowMs: number,
  cfg: BreakerConfig = DEFAULT_BREAKER,
): { breaker: Breaker; allow: boolean } {
  const cur: Breaker = b
    ? { ...b, failures: [...b.failures] }
    : { state: "closed", failures: [], cooldownMs: cfg.baseCooldownMs, consecutiveOpens: 0 };
  if (
    cur.state === "open" &&
    nowMs - (cur.openedAt ?? 0) >= cur.cooldownMs &&
    ev.type === "check"
  ) {
    cur.state = "half_open";
    return { breaker: cur, allow: true };
  }
  if (ev.type === "check") return { breaker: cur, allow: cur.state !== "open" };
  if (ev.type === "success") {
    if (cur.state === "half_open")
      return {
        breaker: {
          state: "closed",
          failures: [],
          cooldownMs: cfg.baseCooldownMs,
          consecutiveOpens: 0,
        },
        allow: true,
      };
    cur.failures = cur.failures.filter((t) => nowMs - t <= cfg.windowMs);
    return { breaker: cur, allow: cur.state !== "open" };
  }
  cur.lastError = ev.error;
  cur.failures = [...cur.failures.filter((t) => nowMs - t <= cfg.windowMs), nowMs];
  if (cur.state === "half_open") {
    cur.consecutiveOpens++;
    cur.cooldownMs = Math.min(cfg.maxCooldownMs, cfg.baseCooldownMs * 2 ** cur.consecutiveOpens);
    cur.state = "open";
    cur.openedAt = nowMs;
  } else if (cur.state === "closed" && cur.failures.length >= cfg.failureThreshold) {
    cur.state = "open";
    cur.openedAt = nowMs;
    cur.consecutiveOpens = Math.max(1, cur.consecutiveOpens);
  }
  return { breaker: cur, allow: cur.state !== "open" };
}

/** Circuit breaker per external integration (host LMS, SMTP, SMS, scanner), so a dead dependency is skipped quickly instead of tying up workers; state is shared through the store. */
export default defineService<
  {
    op: "record" | "check" | "reset" | "status";
    integration: string;
    ok?: boolean;
    errorKind?: string;
    config?: Partial<BreakerConfig>;
  },
  {
    integration: string;
    state: BreakerState;
    allow: boolean;
    failuresInWindow: number;
    retryAfterSec: number | null;
  }
>(
  {
    code: "POE-AUTO-019",
    name: "Protect integrations with circuit breakers",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  ({ op, integration, ok, errorKind, config }, ctx) => {
    const rt = needRt(ctx);
    ensure(
      /^[a-z0-9_.-]{2,40}$/.test(integration),
      "integration name must be 2-40 lowercase characters",
    );
    const cfg = { ...DEFAULT_BREAKER, ...config };
    const now = ctx.now().getTime();
    const prev = rt.store.get<Breaker>("breaker", integration);
    if (op === "reset") {
      rt.store.delete("breaker", integration);
      return {
        integration,
        state: "closed",
        allow: true,
        failuresInWindow: 0,
        retryAfterSec: null,
      };
    }
    if (op === "record" && ok === undefined)
      throw new PoeError("VALIDATION", "'record' needs ok: true|false", 422);
    const { breaker, allow } = step(
      prev,
      op === "record"
        ? ok
          ? { type: "success" }
          : { type: "failure", error: errorKind }
        : { type: "check" },
      now,
      cfg,
    );
    if (op !== "status") rt.store.put("breaker", integration, breaker);
    if (prev?.state !== breaker.state)
      rt.bus.publish("integration.breaker_changed", {
        integration,
        from: prev?.state ?? "closed",
        to: breaker.state,
      });
    return {
      integration,
      state: breaker.state,
      allow: op === "status" ? breaker.state !== "open" : allow,
      failuresInWindow: breaker.failures.length,
      retryAfterSec:
        breaker.state === "open"
          ? Math.max(0, Math.ceil(((breaker.openedAt ?? now) + breaker.cooldownMs - now) / 1000))
          : null,
    };
  },
);
