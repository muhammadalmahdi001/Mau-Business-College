// B2 DIR-027 — Principal-versus-deputy capability matrix, with the guard other services call.
import { prisma } from "./prisma.js";
import { audit, fail, people, nameOf, type Actor } from "./gov-common.js";
import {
  CAPABILITIES,
  grantProblem,
  hasCapability,
  matrixRows,
  type Grant,
} from "./capability-matrix-rules.js";

const loadGrants = (): Promise<Grant[]> =>
  prisma.govCapabilityGrant.findMany({
    select: { role: true, capability: true, granted: true, createdAt: true },
  });

export async function can(actor: Actor, key: string): Promise<boolean> {
  return hasCapability(actor.role, key, await loadGrants());
}

/** Throws 403 unless the actor holds the capability. Use in services that must differ between Principal and Deputy. */
export async function assertCapability(actor: Actor, key: string): Promise<void> {
  if (!(await can(actor, key))) {
    const label = CAPABILITIES.find((c) => c.key === key)?.label ?? key;
    await prisma.auditLog
      .create({
        data: {
          userId: actor.id,
          action: "B2_CAPABILITY_DENIED",
          entityType: "Capability",
          entityId: key,
          metadata: { role: actor.role },
        },
      })
      .catch(() => null);
    fail(403, `Your role is not allowed to do this: ${label.toLowerCase()}.`);
  }
}

export async function matrix() {
  return { rows: matrixRows(await loadGrants()) };
}

export async function myCapabilities(actor: Actor) {
  const grants = await loadGrants();
  return CAPABILITIES.map((c) => ({
    key: c.key,
    label: c.label,
    allowed: hasCapability(actor.role, c.key, grants),
  }));
}

export async function setGrant(
  actor: Actor,
  i: { role: string; capability: string; granted: boolean; reason: string },
) {
  const bad = grantProblem({
    role: i.role,
    key: i.capability,
    reason: i.reason,
    actorRole: actor.role,
    granted: i.granted,
  });
  if (bad) fail(400, bad);
  const g = await prisma.govCapabilityGrant.create({
    data: {
      role: i.role,
      capability: i.capability,
      granted: i.granted,
      reason: i.reason.trim(),
      changedById: actor.id,
    },
  });
  await audit(actor, "CAPABILITY_SET", "Capability", i.capability, {
    role: i.role,
    granted: i.granted,
  });
  return g;
}

export async function history(capability?: string) {
  const rows = await prisma.govCapabilityGrant.findMany({
    where: capability ? { capability } : {},
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const who = await people(rows.map((r) => r.changedById));
  return rows.map((r) => ({
    id: r.id,
    role: r.role,
    capability: r.capability,
    label: CAPABILITIES.find((c) => c.key === r.capability)?.label ?? r.capability,
    granted: r.granted,
    reason: r.reason,
    by: nameOf(who, r.changedById),
    at: r.createdAt,
  }));
}
