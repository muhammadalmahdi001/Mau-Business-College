// A32 ACL015 — temporary delegation: a holder lends part of their own access (max 30 days, never beyond the source grant).
import { prisma } from "./prisma.js";
import { delegatedGrant, delegationLive, delegationProblem } from "./access-ops-rules.js";
import { isActive, type Grant } from "./access-scope-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};
const toGrant = (g: {
  id: string;
  userId: string;
  scopeType: string;
  scopeId: string;
  permission: string;
  status: string;
  expiresAt: Date | null;
  grantedById: string;
  approvedById: string | null;
  lastReviewedAt: Date | null;
  createdAt: Date;
}): Grant => ({ ...g });

export async function delegate(
  input: { grantId: string; toUserId: string; endsAt: Date; reason: string },
  actorId: string,
) {
  const src = await prisma.accessGrant.findUnique({ where: { id: input.grantId } });
  if (!src) return fail(404, "That access does not exist.");
  const bad = delegationProblem(
    { fromUserId: actorId, toUserId: input.toUserId, endsAt: input.endsAt, reason: input.reason },
    src,
  );
  if (bad) fail(400, bad);
  if (!(await prisma.user.findUnique({ where: { id: input.toUserId }, select: { id: true } })))
    fail(404, "That person does not exist.");
  const row = await prisma.accessDelegation.create({
    data: {
      grantId: input.grantId,
      fromUserId: actorId,
      toUserId: input.toUserId,
      endsAt: input.endsAt,
      reason: input.reason.trim(),
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ACCESS_DELEGATED",
      entityType: "AccessDelegation",
      entityId: row.id,
      metadata: { toUserId: input.toUserId, grantId: input.grantId },
    },
  });
  await prisma.notification.create({
    data: {
      userId: input.toUserId,
      channel: "in_app",
      title: "Access delegated to you",
      body: `Temporary access until ${input.endsAt.toISOString().slice(0, 10)}.`,
      sentAt: new Date(),
    },
  });
  return row;
}
export async function endDelegation(id: string, actorId: string, role: string) {
  const d = await prisma.accessDelegation.findUnique({ where: { id } });
  if (!d || d.status !== "active") return fail(404, "Delegation not found.");
  if (d.fromUserId !== actorId && !["SUPER_ADMIN", "PRINCIPAL"].includes(role))
    return fail(403, "Only the person who delegated it, or an administrator, can end it.");
  const row = await prisma.accessDelegation.update({
    where: { id },
    data: { status: "revoked", revokedAt: new Date() },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ACCESS_DELEGATION_ENDED",
      entityType: "AccessDelegation",
      entityId: id,
    },
  });
  return row;
}
/** Grants this user currently holds through delegation (used inside every scope check). */
export async function delegatedGrantsFor(userId: string): Promise<Grant[]> {
  const now = new Date();
  const ds = await prisma.accessDelegation.findMany({
    where: { toUserId: userId, status: "active", endsAt: { gt: now } },
    take: 100,
  });
  if (ds.length === 0) return [];
  const srcs = await prisma.accessGrant.findMany({
    where: { id: { in: ds.map((d) => d.grantId) } },
  });
  const by = new Map(srcs.map((s) => [s.id, toGrant(s)]));
  const out: Grant[] = [];
  for (const d of ds) {
    const s = by.get(d.grantId);
    if (s && delegationLive(d, isActive(s, now), now)) out.push(delegatedGrant(d, s));
  }
  return out;
}
export async function listDelegations(filter: { userId?: string }) {
  return prisma.accessDelegation.findMany({
    where: {
      status: "active",
      ...(filter.userId
        ? { OR: [{ fromUserId: filter.userId }, { toUserId: filter.userId }] }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
