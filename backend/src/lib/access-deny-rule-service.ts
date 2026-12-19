// A32 ACL014 — explicit denials: "this person may not X on this item", which beats any grant or role default.
import { prisma } from "./prisma.js";
import { denyRuleProblem, type DenyRule } from "./access-ops-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function createDeny(
  input: {
    userId: string;
    scopeType: string;
    scopeId: string;
    permission: string;
    reason: string;
    expiresAt?: Date | null;
  },
  actorId: string,
) {
  const bad = denyRuleProblem(input);
  if (bad) fail(400, bad);
  if (input.userId === actorId) fail(403, "You cannot place a denial on yourself.");
  if (!(await prisma.user.findUnique({ where: { id: input.userId }, select: { id: true } })))
    fail(404, "That person does not exist.");
  const row = await prisma.accessDenyRule.create({
    data: {
      ...input,
      reason: input.reason.trim(),
      expiresAt: input.expiresAt ?? null,
      createdById: actorId,
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ACCESS_DENIAL_PLACED",
      entityType: "AccessDenyRule",
      entityId: row.id,
      metadata: { userId: input.userId, scopeType: input.scopeType, permission: input.permission },
    },
  });
  return row;
}
export async function revokeDeny(id: string, actorId: string) {
  const r = await prisma.accessDenyRule.findUnique({ where: { id } });
  if (!r || r.revokedAt) return fail(404, "Denial not found.");
  const row = await prisma.accessDenyRule.update({
    where: { id },
    data: { revokedAt: new Date() },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ACCESS_DENIAL_LIFTED",
      entityType: "AccessDenyRule",
      entityId: id,
    },
  });
  return row;
}
export async function loadDenyRules(userId: string): Promise<DenyRule[]> {
  return prisma.accessDenyRule.findMany({
    where: { userId, revokedAt: null },
    select: {
      userId: true,
      scopeType: true,
      scopeId: true,
      permission: true,
      expiresAt: true,
      revokedAt: true,
    },
    take: 200,
  });
}
export async function listDenies(userId?: string) {
  return prisma.accessDenyRule.findMany({
    where: { revokedAt: null, ...(userId ? { userId } : {}) },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
