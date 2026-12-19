// A32 ACL013 — permission inheritance rules: by default a parent-scope grant covers what is under it; a grant can be set to cover only itself.
import { prisma } from "./prisma.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function setInherit(grantId: string, inherit: boolean, actorId: string) {
  const g = await prisma.accessGrant.findUnique({
    where: { id: grantId },
    select: { id: true, status: true },
  });
  if (!g) return fail(404, "Grant not found.");
  if (g.status === "revoked" || g.status === "rejected")
    return fail(409, "That grant is no longer in force.");
  const row = await prisma.accessGrantRule.upsert({
    where: { grantId },
    create: { grantId, inherit, setById: actorId },
    update: { inherit, setById: actorId, updatedAt: new Date() },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: inherit ? "ACCESS_INHERITANCE_ON" : "ACCESS_INHERITANCE_OFF",
      entityType: "AccessGrant",
      entityId: grantId,
    },
  });
  return row;
}
/** Grant ids (for this user) that must not cover child scopes. Used by every scope check. */
export async function noInheritIds(userId: string): Promise<Set<string>> {
  const grants = await prisma.accessGrant.findMany({
    where: { userId, status: { in: ["active", "pending_approval"] } },
    select: { id: true },
    take: 500,
  });
  if (grants.length === 0) return new Set();
  const rules = await prisma.accessGrantRule.findMany({
    where: { grantId: { in: grants.map((g) => g.id) }, inherit: false },
    select: { grantId: true },
  });
  return new Set(rules.map((r) => r.grantId));
}
export async function listNonInheriting() {
  return prisma.accessGrantRule.findMany({
    where: { inherit: false },
    orderBy: { updatedAt: "desc" },
    take: 200,
  });
}
