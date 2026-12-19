// B2 WFL-003 — an approver hands their workflow approvals to someone else for a period.
import { prisma } from "./prisma.js";
import {
  delegationAppliesTo,
  isActiveDelegation,
  validateDelegation,
} from "./wf-delegation-rules.js";
import { audit, fail, isWfAdmin, nameMap, notifyUsers, type Actor } from "./wf-common.js";
import type { DelegatorLite } from "./wf-engine-guard-rules.js";
import { assertDelegationAllowed } from "./wf-delegation-limit-service.js"; // B3 DIR-025

export type NewDelegation = {
  toUserId: string;
  definitionId?: string | null;
  startsAt: Date;
  endsAt: Date;
  reason: string;
};

export async function createDelegation(actor: Actor, input: NewDelegation) {
  const now = new Date();
  const [toUser, delegatedAway, actingDelegate] = await Promise.all([
    prisma.user.findFirst({
      where: { id: input.toUserId, isActive: true },
      select: { id: true, role: true },
    }),
    prisma.wfDelegation.count({
      where: { fromUserId: input.toUserId, revokedAt: null, endsAt: { gte: now } },
    }),
    prisma.wfDelegation.count({
      where: { toUserId: actor.id, revokedAt: null, startsAt: { lte: now }, endsAt: { gte: now } },
    }),
  ]);
  if (!toUser) fail(400, "Choose a colleague who has an active account.");
  const problem = validateDelegation({
    fromUserId: actor.id,
    toUserId: input.toUserId,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    now,
    toHasDelegatedAway: delegatedAway > 0,
    fromIsActingDelegate: actingDelegate > 0,
  });
  if (problem) fail(400, problem);
  await assertDelegationAllowed(actor, {
    toUserId: input.toUserId,
    definitionId: input.definitionId,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
  }); // B3 DIR-025
  if (input.reason.trim().length < 3)
    fail(400, "Say why you are delegating (for example: on leave).");
  if (input.definitionId) {
    const def = await prisma.workflowDefinition.findUnique({
      where: { id: input.definitionId },
      select: { id: true },
    });
    if (!def) fail(400, "That workflow no longer exists.");
  }
  const row = await prisma.wfDelegation.create({
    data: {
      fromUserId: actor.id,
      toUserId: input.toUserId,
      definitionId: input.definitionId ?? null,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      reason: input.reason.trim(),
      createdById: actor.id,
    },
  });
  const names = await nameMap([actor.id]);
  await notifyUsers(
    [input.toUserId],
    "Approvals delegated to you",
    `${names.get(actor.id) ?? "A colleague"} delegated their workflow approvals to you until ${input.endsAt.toDateString()}. Reason: ${input.reason.trim()}`,
  );
  await audit(actor, "DELEGATION_CREATED", row.id, {
    toUserId: input.toUserId,
    definitionId: input.definitionId ?? null,
  });
  return row;
}

export async function revokeDelegation(actor: Actor, id: string) {
  const row = await prisma.wfDelegation.findUnique({ where: { id } });
  if (!row) fail(404, "Delegation not found.");
  if (row.fromUserId !== actor.id && !isWfAdmin(actor.role))
    fail(403, "Only the person who delegated, or an administrator, can revoke it.");
  if (row.revokedAt) fail(409, "This delegation was already revoked.");
  const out = await prisma.wfDelegation.update({
    where: { id },
    data: { revokedAt: new Date(), revokedById: actor.id },
  });
  await notifyUsers(
    [row.toUserId],
    "Delegation revoked",
    "A delegation of workflow approvals to you was revoked.",
  );
  await audit(actor, "DELEGATION_REVOKED", id, {});
  return out;
}

async function describe(rows: Awaited<ReturnType<typeof prisma.wfDelegation.findMany>>) {
  const names = await nameMap(rows.flatMap((r) => [r.fromUserId, r.toUserId]));
  const defs = await prisma.workflowDefinition.findMany({
    where: { id: { in: rows.map((r) => r.definitionId).filter((x): x is string => !!x) } },
    select: { id: true, name: true },
  });
  const defName = new Map(defs.map((d) => [d.id, d.name]));
  const now = new Date();
  return rows.map((r) => ({
    id: r.id,
    fromUserId: r.fromUserId,
    fromName: names.get(r.fromUserId) ?? "Unknown user",
    toUserId: r.toUserId,
    toName: names.get(r.toUserId) ?? "Unknown user",
    workflow: r.definitionId ? (defName.get(r.definitionId) ?? "One workflow") : "All workflows",
    startsAt: r.startsAt.toISOString(),
    endsAt: r.endsAt.toISOString(),
    reason: r.reason,
    revokedAt: r.revokedAt?.toISOString() ?? null,
    state: r.revokedAt
      ? "revoked"
      : r.endsAt < now
        ? "ended"
        : r.startsAt > now
          ? "scheduled"
          : "active",
  }));
}

export async function myDelegations(actor: Actor) {
  const [given, received] = await Promise.all([
    prisma.wfDelegation.findMany({
      where: { fromUserId: actor.id },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.wfDelegation.findMany({
      where: { toUserId: actor.id },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  ]);
  return { given: await describe(given), received: await describe(received) };
}

export async function allDelegations(actor: Actor) {
  if (!isWfAdmin(actor.role) && !["AUDITOR", "QA_OFFICER"].includes(actor.role))
    fail(403, "Only administrators and auditors can see every delegation.");
  return describe(
    await prisma.wfDelegation.findMany({ orderBy: { createdAt: "desc" }, take: 300 }),
  );
}

/** People who have an active delegation to `userId` that covers this workflow, with the role of each delegator. */
export async function activeDelegatorsFor(
  userId: string,
  definitionId: string,
  now = new Date(),
): Promise<DelegatorLite[]> {
  const rows = await prisma.wfDelegation.findMany({
    where: { toUserId: userId, revokedAt: null, startsAt: { lte: now }, endsAt: { gte: now } },
  });
  const usable = rows.filter(
    (r) => isActiveDelegation(r, now) && delegationAppliesTo(r, definitionId),
  );
  if (!usable.length) return [];
  const users = await prisma.user.findMany({
    where: { id: { in: usable.map((r) => r.fromUserId) }, isActive: true },
    select: { id: true, role: true },
  });
  return users.map((u) => ({ fromUserId: u.id, fromRole: u.role as string }));
}
