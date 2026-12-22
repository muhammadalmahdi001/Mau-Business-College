import { prisma } from "./prisma.js";

export type UserRoleGrantState = {
  role: string;
  expiresAt: Date | null;
  revokedAt: Date | null;
};

export function isActiveUserRoleGrant(
  grant: UserRoleGrantState,
  now = new Date(),
): boolean {
  return grant.revokedAt === null && (grant.expiresAt === null || grant.expiresAt > now);
}

export function effectiveRoleNames(
  primaryRole: string,
  grants: UserRoleGrantState[],
  now = new Date(),
): string[] {
  return [...new Set([primaryRole, ...grants.filter((g) => isActiveUserRoleGrant(g, now)).map((g) => g.role)])];
}

export function firstAuthorizedGrantRole(
  requiredRoles: readonly string[],
  grants: UserRoleGrantState[],
  now = new Date(),
): string | null {
  return (
    grants.find(
      (grant) => requiredRoles.includes(grant.role) && isActiveUserRoleGrant(grant, now),
    )?.role ?? null
  );
}

export async function getActiveUserRoleGrants(userId: string, now = new Date()) {
  return prisma.userRoleGrant.findMany({
    where: {
      userId,
      revokedAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    select: { role: true, expiresAt: true, revokedAt: true },
    orderBy: { createdAt: "desc" },
  });
}
