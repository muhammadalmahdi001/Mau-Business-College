// A37 REG011 — responsible-person assignment. Each requirement has a named owner (accountable), optional reviewer (checks the owner's work, never the same person) and backup. Only active staff accounts
// can hold a role; an owner must be transferred, not duplicated; the previous owner is told. owners without an active owner are listed (mandatory first), and each person can see their own workload.
// Leavers' ownerships are surfaced by the orphan check so offboarding (IAM044) can reassign them.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { ownerGaps, ownerProblem, reviewerConflict } from "./a37-reg-rules.js";
import { mayRead, mayWrite, requirementOrFail } from "./reg-core-37.js";
export async function assign(
  actor: { id: string; role: string },
  requirementId: string,
  userId: string,
  kind: string,
  now = new Date(),
) {
  if (!mayWrite(actor.role)) return fail(403, "Not allowed.");
  const r = await requirementOrFail(requirementId),
    u = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, isActive: true },
    });
  if (!u) return fail(404, "User not found.");
  const cur = await prisma.requirementOwner.findMany({
      where: { requirementId, endedAt: null },
      select: { userId: true, kind: true },
    }),
    bad = ownerProblem({
      kind,
      userRole: u.role,
      active: u.isActive,
      requirementCategory: r.category,
      existingKinds: cur.map((c) => c.kind),
    });
  if (bad) return fail(400, bad);
  const owner = cur.find((c) => c.kind === "owner");
  if (kind === "reviewer" && owner) {
    const c = reviewerConflict(owner.userId, userId);
    if (c) return fail(400, c);
  }
  if (kind === "owner" && cur.some((c) => c.kind === "reviewer" && c.userId === userId))
    return fail(400, "That person is already the reviewer; the owner and reviewer must differ.");
  if (cur.some((c) => c.userId === userId && c.kind === kind))
    return fail(409, "Already assigned.");
  const row = await prisma.requirementOwner.create({
    data: { requirementId, userId, kind, assignedById: actor.id, assignedAt: now },
  });
  await notify(
    userId,
    `You are now ${kind} of a compliance requirement`,
    r.requirement.slice(0, 140),
  );
  await audit(actor.id, "REQUIREMENT_OWNER_ASSIGNED", "ComplianceRequirement", requirementId, {
    userId,
    kind,
  });
  return row;
}
export async function transferOwner(
  actor: { id: string; role: string },
  requirementId: string,
  newOwnerId: string,
  now = new Date(),
) {
  if (!mayWrite(actor.role)) return fail(403, "Not allowed.");
  const cur = await prisma.requirementOwner.findFirst({
    where: { requirementId, kind: "owner", endedAt: null },
  });
  if (cur) {
    if (cur.userId === newOwnerId) return fail(409, "That person already owns it.");
    await prisma.requirementOwner.update({ where: { id: cur.id }, data: { endedAt: now } });
    await notify(
      cur.userId,
      "Compliance ownership transferred",
      "You are no longer the owner of a requirement.",
    );
  }
  try {
    return await assign(actor, requirementId, newOwnerId, "owner", now);
  } catch (e) {
    if (cur)
      await prisma.requirementOwner.update({ where: { id: cur.id }, data: { endedAt: null } });
    throw e;
  }
}
export async function release(actor: { id: string; role: string }, id: string, now = new Date()) {
  if (!mayWrite(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.requirementOwner.updateMany({
    where: { id, endedAt: null },
    data: { endedAt: now },
  });
  if (!r.count) return fail(404, "No such active assignment.");
  await audit(actor.id, "REQUIREMENT_OWNER_RELEASED", "RequirementOwner", id);
  return { released: true };
}
export async function forRequirement(actor: { role: string }, requirementId: string) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  return prisma.requirementOwner.findMany({ where: { requirementId, endedAt: null }, take: 20 });
}
export async function mine(actor: { id: string }) {
  const os = await prisma.requirementOwner.findMany({
    where: { userId: actor.id, endedAt: null },
    take: 200,
  });
  const rs = await prisma.complianceRequirement.findMany({
    where: { id: { in: os.map((o) => o.requirementId) } },
    select: { id: true, regulator: true, requirement: true, status: true, nextReviewDue: true },
    take: 200,
  });
  return os.map((o) => ({ kind: o.kind, ...rs.find((r) => r.id === o.requirementId) }));
}
export async function gaps(actor: { role: string }) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  const reqs = await prisma.complianceRequirement.findMany({
      select: { id: true, mandatory: true, regulator: true, requirement: true },
      take: 3000,
    }),
    os = await prisma.requirementOwner.findMany({
      where: { endedAt: null },
      select: { requirementId: true, kind: true, userId: true },
      take: 20_000,
    }),
    active = new Set(
      (
        await prisma.user.findMany({
          where: { id: { in: [...new Set(os.map((o) => o.userId))] }, isActive: true },
          select: { id: true },
        })
      ).map((u) => u.id),
    );
  const g = ownerGaps(
    reqs,
    os.map((o) => ({ requirementId: o.requirementId, kind: o.kind, active: active.has(o.userId) })),
  );
  return {
    requirements: reqs.length,
    withoutActiveOwner: g.length,
    mandatoryWithout: g.filter((x) => x.mandatory).length,
    detail: reqs.filter((r) => g.some((x) => x.id === r.id)).slice(0, 100),
  };
}
