// A32 ACL016 — time-limited grants: see what is about to lapse, remind holders, renew with a reason.
import { prisma } from "./prisma.js";
import { expiringSoon, reminderDue, renewalProblem } from "./access-ops-rules.js";
import { type Grant } from "./access-scope-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function listExpiring(days = 14) {
  const rows = await prisma.accessGrant.findMany({
    where: {
      status: "active",
      expiresAt: { not: null, lte: new Date(Date.now() + days * 86_400_000) },
    },
    take: 500,
  });
  return expiringSoon(rows as Grant[], new Date(), days);
}
export async function renewGrant(
  grantId: string,
  newExpiry: Date,
  reason: string,
  actorId: string,
) {
  const g = await prisma.accessGrant.findUnique({ where: { id: grantId } });
  if (!g) return fail(404, "Grant not found.");
  if (g.userId === actorId) return fail(403, "You cannot renew your own access.");
  const bad = renewalProblem(g, newExpiry, reason);
  if (bad) fail(400, bad);
  const row = await prisma.accessGrant.update({
    where: { id: grantId },
    data: {
      expiresAt: newExpiry,
      note: `${g.note ? g.note + " | " : ""}Renewed: ${reason.trim()}`.slice(0, 500),
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ACCESS_GRANT_RENEWED",
      entityType: "AccessGrant",
      entityId: grantId,
      metadata: { from: g.expiresAt, to: newExpiry },
    },
  });
  return row;
}
/** Tell holders their access is about to end. At most one reminder per grant per week. */
export async function sendExpiryReminders(now = new Date()) {
  const rows = await prisma.accessGrant.findMany({
    where: {
      status: "active",
      expiresAt: { gt: now, lte: new Date(now.getTime() + 7 * 86_400_000) },
    },
    take: 500,
  });
  let sent = 0;
  for (const g of rows) {
    if (!reminderDue(g, now)) continue;
    const title = `Your ${g.scopeType} access ends soon`;
    const recent = await prisma.notification.findFirst({
      where: {
        userId: g.userId,
        title,
        createdAt: { gte: new Date(now.getTime() - 7 * 86_400_000) },
      },
      select: { id: true },
    });
    if (recent) continue;
    await prisma.notification.create({
      data: {
        userId: g.userId,
        channel: "in_app",
        title,
        body: `Your ${g.permission} access ends on ${g.expiresAt!.toISOString().slice(0, 10)}. Ask an administrator to renew it if you still need it.`,
        sentAt: now,
      },
    });
    sent++;
  }
  return { sent };
}
