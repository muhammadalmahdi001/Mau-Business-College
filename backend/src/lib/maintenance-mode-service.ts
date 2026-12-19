// A38 LMS039 — system-wide maintenance mode. Admins schedule a window (or start one now); during it every API call answers 503 + Retry-After with the message, except health checks, sign-in,
// administrators and any role the window allows. The middleware peeks at the bearer token itself (it runs before route auth). State is cached for a few seconds and refreshed on every change.
import type { NextFunction, Request, Response } from "express";
import { verifyAccessToken } from "./jwt-claims.js";
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { maintenanceDecision, windowProblem, type Window } from "./a38-lms-rules.js";
import { resolveJwtSecret } from "./jwt-secret.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"];
let cache: { at: number; rows: Window[] } = { at: 0, rows: [] };
async function windows(now = Date.now()) {
  if (now - cache.at < 5000) return cache.rows;
  const rows = await prisma.maintenanceWindow
    .findMany({
      where: { active: true, endsAt: { gt: new Date(now) } },
      orderBy: { startsAt: "asc" },
      take: 20,
    })
    .catch(() => []);
  cache = {
    at: now,
    rows: rows.map((r) => ({
      startsAt: r.startsAt,
      endsAt: r.endsAt,
      active: r.active,
      message: r.message,
      allowRoles: r.allowRoles as string[],
    })),
  };
  return cache.rows;
}
const roleOf = (req: Request): { role: string } | null => {
  const h = req.headers.authorization;
  if (!h?.startsWith("Bearer ")) return null;
  try {
    const p = verifyAccessToken(h.slice(7), resolveJwtSecret()) as { role?: string };
    return p.role ? { role: p.role } : null;
  } catch {
    return null;
  }
};
export async function maintenanceMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!req.path.startsWith("/api/")) return next();
  const rows = await windows();
  if (!rows.length) return next();
  const now = new Date(),
    user = roleOf(req);
  for (const w of rows) {
    const d = maintenanceDecision(w, now, user, req.path);
    if (d.blocked) {
      res.setHeader("Retry-After", String(d.retryAfterSeconds));
      return res
        .status(503)
        .json({ message: d.message, code: "MAINTENANCE", retryAfterSeconds: d.retryAfterSeconds });
    }
  }
  next();
}
export async function schedule(
  actor: { id: string; role: string },
  o: { startsAt: Date; endsAt: Date; message: string; allowRoles?: string[] },
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = windowProblem(o.startsAt, o.endsAt, o.message);
  if (bad) return fail(400, bad);
  const row = await prisma.maintenanceWindow.create({
    data: {
      startsAt: o.startsAt,
      endsAt: o.endsAt,
      message: o.message.trim(),
      allowRoles: (o.allowRoles ?? []) as never,
      createdById: actor.id,
    },
  });
  cache.at = 0;
  await audit(actor.id, "MAINTENANCE_SCHEDULED", "MaintenanceWindow", row.id, {
    startsAt: o.startsAt,
    endsAt: o.endsAt,
  });
  return row;
}
export const startNow = (
  actor: { id: string; role: string },
  minutes: number,
  message: string,
  now = new Date(),
) =>
  minutes < 1 || minutes > 720
    ? fail(400, "Between 1 minute and 12 hours.")
    : schedule(actor, {
        startsAt: new Date(now.getTime() - 1000),
        endsAt: new Date(now.getTime() + minutes * 60_000),
        message,
      });
export async function endNow(actor: { id: string; role: string }, now = new Date()) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.maintenanceWindow.updateMany({
    where: { active: true, endsAt: { gt: now } },
    data: { active: false },
  });
  cache.at = 0;
  await audit(actor.id, "MAINTENANCE_ENDED", "MaintenanceWindow", "all", { count: r.count });
  return { ended: r.count };
}
export const upcoming = async (actor: { role: string }) =>
  ADMINS.includes(actor.role) || ["PRINCIPAL", "REGISTRAR"].includes(actor.role)
    ? prisma.maintenanceWindow.findMany({
        where: { active: true, endsAt: { gt: new Date() } },
        orderBy: { startsAt: "asc" },
        take: 20,
      })
    : fail(403, "Not allowed.");
export async function publicStatus(now = new Date()) {
  const rows = await windows(now.getTime());
  const w = rows.find((r) => now >= r.startsAt && now < r.endsAt),
    next = rows.find((r) => r.startsAt > now);
  return {
    inMaintenance: !!w,
    message: w?.message ?? null,
    endsAt: w?.endsAt ?? null,
    nextWindow: next
      ? { startsAt: next.startsAt, endsAt: next.endsAt, message: next.message }
      : null,
  };
}
