// A36 LIB026 — resource-access expiry. A librarian grants a user access to a restricted resource until a date; the grant is created in the old LibraryAccessGrant table (so the existing access check honours it) and recorded here with its end date. A sweep warns the person a week before and revokes the grant when it lapses.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { expiryAction, expiryProblem } from "./a36-lib-rules.js";
import { resourceOf, staffOnly, type Actor } from "./library-policy-core.js";
export async function grantUntil(
  actor: Actor,
  resourceId: string,
  userId: string,
  expiresAt: Date,
  reason?: string,
  now = new Date(),
) {
  staffOnly(actor);
  const r = await resourceOf(resourceId);
  const bad = expiryProblem(expiresAt, now);
  if (bad) return fail(400, bad);
  if (!(await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })))
    return fail(404, "User not found.");
  await prisma.libraryAccessGrant.upsert({
    where: { userId_resourceId: { userId, resourceId } },
    create: { userId, resourceId, grantedById: actor.id },
    update: { grantedById: actor.id, grantedAt: now },
  });
  const cur = await prisma.libraryGrantExpiry.findFirst({
    where: { userId, resourceId, revokedAt: null },
  });
  const row = cur
    ? await prisma.libraryGrantExpiry.update({
        where: { id: cur.id },
        data: { expiresAt, reason: reason ?? cur.reason, warnedAt: null },
      })
    : await prisma.libraryGrantExpiry.create({
        data: { userId, resourceId, expiresAt, reason: reason ?? null, grantedById: actor.id },
      });
  await audit(actor.id, "LIBRARY_ACCESS_GRANTED_UNTIL", "LibraryResource", resourceId, {
    userId,
    expiresAt,
  });
  await notify(
    userId,
    "Library access granted",
    `You can open "${r.title}" until ${expiresAt.toISOString().slice(0, 10)}.`,
  );
  return row;
}
export async function expirySweep(now = new Date()) {
  const open = await prisma.libraryGrantExpiry.findMany({ where: { revokedAt: null }, take: 1000 });
  let warned = 0,
    revoked = 0;
  for (const e of open) {
    const a = expiryAction(e, now);
    if (a === "none") continue;
    const r = await prisma.libraryResource.findUnique({
      where: { id: e.resourceId },
      select: { title: true },
    });
    if (a === "warn") {
      await prisma.libraryGrantExpiry.update({ where: { id: e.id }, data: { warnedAt: now } });
      await notify(
        e.userId,
        "Library access ending soon",
        `Your access to "${r?.title ?? "a resource"}" ends on ${e.expiresAt.toISOString().slice(0, 10)}.`,
      );
      warned++;
    } else {
      await prisma.libraryAccessGrant.deleteMany({
        where: { userId: e.userId, resourceId: e.resourceId },
      });
      await prisma.libraryGrantExpiry.update({ where: { id: e.id }, data: { revokedAt: now } });
      await notify(
        e.userId,
        "Library access ended",
        `Your access to "${r?.title ?? "a resource"}" has ended.`,
      );
      await audit(null, "LIBRARY_ACCESS_EXPIRED", "LibraryResource", e.resourceId, {
        userId: e.userId,
      });
      revoked++;
    }
  }
  const lic = await licenceLapse(now);
  return { warned, revoked, licencesLapsed: lic };
}
async function licenceLapse(now: Date) {
  const m = await prisma.libraryResourceMeta.updateMany({
    where: { licenceExpiresAt: { lte: now }, availability: { not: "unavailable" } },
    data: { availability: "unavailable", updatedAt: now },
  });
  return m.count;
}
export async function myAccessEnds(userId: string) {
  return prisma.libraryGrantExpiry.findMany({
    where: { userId, revokedAt: null },
    orderBy: { expiresAt: "asc" },
    take: 50,
  });
}
export async function expiringSoon(actor: Actor, days = 30, now = new Date()) {
  staffOnly(actor);
  return prisma.libraryGrantExpiry.findMany({
    where: { revokedAt: null, expiresAt: { lte: new Date(now.getTime() + days * 86_400_000) } },
    orderBy: { expiresAt: "asc" },
    take: 200,
  });
}
let timer: NodeJS.Timeout | null = null;
export function startLibraryExpirySweep(): boolean {
  if (timer || process.env.LIBRARY_EXPIRY_SWEEP_ENABLED === "false") return false;
  timer = setInterval(
    () => void expirySweep().catch((e) => console.error("[library-expiry]", e)),
    3_600_000,
  );
  timer.unref?.();
  return true;
}
export function stopLibraryExpirySweep() {
  if (timer) clearInterval(timer);
  timer = null;
}
