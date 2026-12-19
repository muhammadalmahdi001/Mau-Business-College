// A37 SEC015 — rate limiting. Every API request is counted against a sliding window per client (signed-in user, or network address when anonymous) and per request class (auth, write, read,
// export, public). Over the limit → 429 with Retry-After and X-RateLimit headers, and the hit is reported to the abuse service. Limits are configurable (setting sec37.limits) and the whole
// limiter is off until switched on (sec37.rateLimit). Counters are per server instance; run a shared store (Redis) if the API is scaled out.
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { fail, audit } from "./a35-kit.js";
import {
  DEFAULT_LIMITS,
  limitsProblem,
  rateClass,
  rateKey,
  SKIP_RATE_PATHS,
  slide,
  type RateClass,
} from "./a37-sec-rules.js";
import { ADMIN_ROLES, peek, set } from "./sec-config-core.js";
import { noteLimitHit } from "./api-abuse-service.js";
import { effectiveLimit } from "./a39-perf-rules.js";
import { refresh as refreshRoleLimits, roleMultipliers } from "./role-rate-limit-service.js"; // A39 PERF013
const windows = new Map<string, number[]>();
export const enabled = () => peek<boolean>("rateLimit", false);
export const limits = () => ({
  ...DEFAULT_LIMITS,
  ...peek<Partial<typeof DEFAULT_LIMITS>>("limits", {}),
});
const roleOf = (req: Request): string | undefined => {
  try {
    const a = req.headers.authorization;
    return a?.startsWith("Bearer ")
      ? (jwt.decode(a.slice(7)) as { role?: string } | null)?.role
      : undefined;
  } catch {
    return undefined;
  }
};
const userIdOf = (req: Request): string | undefined => {
  try {
    const a = req.headers.authorization;
    return a?.startsWith("Bearer ")
      ? (jwt.decode(a.slice(7)) as { sub?: string } | null)?.sub
      : undefined;
  } catch {
    return undefined;
  }
};
export function rateLimitMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!enabled() || SKIP_RATE_PATHS.includes(req.originalUrl.split("?")[0])) return next();
  void refreshRoleLimits().catch(() => undefined);
  const cls = rateClass(req.method, req.originalUrl.split("?")[0]),
    base = limits()[cls],
    l = { ...base, limit: effectiveLimit(base.limit, roleOf(req), roleMultipliers()) },
    key = rateKey(userIdOf(req), req.ip, cls),
    now = Date.now();
  const r = slide(windows.get(key) ?? [], now, l.limit, l.windowMs);
  windows.set(key, r.hits);
  if (windows.size > 50_000)
    for (const [k, v] of windows)
      if (!v.length || now - v[v.length - 1] > 3_600_000) windows.delete(k);
  res.setHeader("X-RateLimit-Limit", String(l.limit));
  res.setHeader("X-RateLimit-Remaining", String(r.remaining));
  if (r.allowed) return next();
  noteLimitHit(key.split("|")[1], now);
  res.setHeader("Retry-After", String(r.retryAfterSec));
  return res
    .status(429)
    .json({
      message: `Too many requests. Try again in ${r.retryAfterSec} seconds.`,
      code: "RATE_LIMITED",
    });
}
export async function configure(
  actor: { id: string; role: string },
  o: {
    enabled?: boolean;
    limits?: Partial<Record<RateClass, { limit: number; windowMs: number }>>;
  },
) {
  if (!ADMIN_ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  if (o.limits) {
    const bad = limitsProblem(o.limits);
    if (bad) return fail(400, bad);
    await set("limits", { ...peek("limits", {}), ...o.limits }, actor.id);
  }
  if (o.enabled !== undefined) await set("rateLimit", o.enabled, actor.id);
  await audit(actor.id, "SEC_RATE_LIMIT_CONFIG", "SystemSetting", "sec37.limits", {
    enabled: o.enabled,
    classes: Object.keys(o.limits ?? {}),
  });
  return status(actor);
}
export const status = (actor: { role: string }) =>
  [...ADMIN_ROLES, "AUDITOR"].includes(actor.role)
    ? { enabled: enabled(), limits: limits(), trackedClients: windows.size }
    : fail(403, "Not allowed.");
