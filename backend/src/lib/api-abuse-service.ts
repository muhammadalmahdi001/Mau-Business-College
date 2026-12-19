// A37 SEC017 — API abuse protection. Clients that keep hitting rate limits (5 hits in 5 minutes) are blocked for 15 minutes; clients whose traffic looks like record enumeration, probing
// (mostly 4xx) or flooding are logged as abuse events and blocked. Blocks are per signed-in user (or per network address when anonymous) and visible to administrators, who can lift them.
import type { NextFunction, Request, Response } from "express";
import { prisma } from "./prisma.js";
import { fail, audit } from "./a35-kit.js";
import { abusePattern, BLOCK_MS, shouldBlock, type Pattern } from "./a37-sec-rules.js";
import { ADMIN_ROLES, peek, set } from "./sec-config-core.js";
const limitHits = new Map<string, number[]>(),
  blocks = new Map<string, number>(),
  traffic = new Map<string, { start: number; ids: Set<string>; n: number; e4: number }>();
export const enabled = () => peek<boolean>("abuse", false);
export const isBlocked = (key: string, now = Date.now()) => {
  const t = blocks.get(key);
  if (!t) return 0;
  if (t <= now) {
    blocks.delete(key);
    return 0;
  }
  return Math.ceil((t - now) / 1000);
};
export async function logEvent(key: string, kind: string, detail?: string) {
  await prisma.apiAbuseEvent
    .create({ data: { key, kind, detail: detail?.slice(0, 300) ?? null } })
    .catch(() => undefined);
}
/** Called by the rate limiter every time a request is refused. */
export function noteLimitHit(key: string, now = Date.now()) {
  const h = [...(limitHits.get(key) ?? []), now].filter((t) => now - t < 600_000);
  limitHits.set(key, h);
  if (shouldBlock(h, now) && !isBlocked(key, now)) {
    blocks.set(key, now + BLOCK_MS);
    void logEvent(key, "blocked", "repeated rate-limit hits");
  }
}
export function abuseMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!enabled()) return next();
  const uid = (req as { user?: { id?: string } }).user?.id,
    key = uid ? `u:${uid}` : `ip:${req.ip ?? "?"}`;
  const wait = isBlocked(key);
  if (wait) {
    res.setHeader("Retry-After", String(wait));
    return res
      .status(429)
      .json({
        message: "Too many requests. This client is temporarily blocked.",
        code: "API_ABUSE_BLOCKED",
      });
  }
  const now = Date.now();
  let t = traffic.get(key);
  if (!t || now - t.start > 5 * 60_000) {
    t = { start: now, ids: new Set(), n: 0, e4: 0 };
    traffic.set(key, t);
    if (traffic.size > 20_000) traffic.clear();
  }
  t.n++;
  const m = /\/([a-z0-9]{20,30})(?:\/|$)/i.exec(req.path);
  if (m) t.ids.add(m[1]);
  res.on("finish", () => {
    if (res.statusCode >= 400 && res.statusCode < 500) t!.e4++;
    const p: Pattern = {
      distinctIds: t!.ids.size,
      requests: t!.n,
      errors4xx: t!.e4,
      minutes: Math.max(1, (Date.now() - t!.start) / 60_000),
    };
    const kind = abusePattern(p);
    if (kind && !isBlocked(key)) {
      blocks.set(key, Date.now() + BLOCK_MS);
      void logEvent(key, kind, JSON.stringify(p));
    }
  });
  next();
}
export async function setEnabled(actor: { id: string; role: string }, on: boolean) {
  if (!ADMIN_ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  await set("abuse", on, actor.id);
  await audit(actor.id, "SEC_ABUSE_SWITCH", "SystemSetting", "sec37.abuse", { on });
  return { on };
}
export async function report(actor: { role: string }) {
  if (![...ADMIN_ROLES, "AUDITOR"].includes(actor.role)) return fail(403, "Not allowed.");
  return {
    enabled: enabled(),
    blockedNow: [...blocks]
      .filter(([, t]) => t > Date.now())
      .map(([key, t]) => ({ key, secondsLeft: Math.ceil((t - Date.now()) / 1000) })),
    recent: await prisma.apiAbuseEvent.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
  };
}
export async function unblock(actor: { id: string; role: string }, key: string) {
  if (!ADMIN_ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  const had = blocks.delete(key);
  limitHits.delete(key);
  await audit(actor.id, "SEC_ABUSE_UNBLOCK", "ApiClient", key);
  return { unblocked: had };
}
