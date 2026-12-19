// A39 PERF013 — rate limits by user and service. The A37 limiter limits by request class (auth, write, read, export, public); this adds a per-role multiplier (trainers 200%, learners 100%, integrations 500%…) applied to the class limit. rateLimitMiddleware calls roleMultipliers() (an in-memory copy refreshed on every change and every five minutes) and effectiveLimit() from the rules. Setting nothing leaves behaviour unchanged.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { roleLimitProblem } from "./a39-perf-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"];
let cache: Record<string, number> = {};
let loadedAt = 0;
export const roleMultipliers = () => cache;
export async function refresh(now = Date.now()) {
  if (now - loadedAt < 300_000 && loadedAt) return cache;
  loadedAt = now;
  try {
    cache = Object.fromEntries(
      (await prisma.roleRateLimit.findMany({ take: 100 })).map((r) => [r.role, r.multiplierPct]),
    );
  } catch {
    /* keep the last copy */
  }
  return cache;
}
export async function setRole(
  actor: { id: string; role: string },
  r: { role: string; multiplierPct: number },
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = roleLimitProblem(r);
  if (bad) return fail(400, bad);
  const row = await prisma.roleRateLimit.upsert({
    where: { role: r.role },
    create: { role: r.role, multiplierPct: r.multiplierPct, updatedById: actor.id },
    update: { multiplierPct: r.multiplierPct, updatedById: actor.id, updatedAt: new Date() },
  });
  loadedAt = 0;
  await refresh();
  await audit(actor.id, "ROLE_RATE_LIMIT_SET", "RoleRateLimit", row.id, r);
  return row;
}
export async function removeRole(actor: { id: string; role: string }, role: string) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const n = await prisma.roleRateLimit.deleteMany({ where: { role } });
  if (!n.count) return fail(404, "No limit set for that role.");
  loadedAt = 0;
  await refresh();
  await audit(actor.id, "ROLE_RATE_LIMIT_SET", "RoleRateLimit", role, { removed: true });
  return { removed: true };
}
export const list = async (actor: { role: string }) =>
  ADMINS.includes(actor.role) || actor.role === "AUDITOR"
    ? prisma.roleRateLimit.findMany({ orderBy: { role: "asc" }, take: 100 })
    : fail(403, "Not allowed.");
