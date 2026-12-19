// B3 DIR-025 — set limits on delegation, enforce them when a delegation is made or used, and keep a breach log.
import { prisma } from "./prisma.js";
import {
  checkDelegateAction,
  checkNewDelegation,
  describeLimit,
  limitProblem,
  pickLimit,
  type Breach,
  type Limit,
  type LimitInput,
} from "./wf-delegation-limit-rules.js";
import { audit, fail, nameMap, notifyUsers, type Actor } from "./wf-common.js";

const asList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

type Row = Awaited<ReturnType<typeof prisma.wfDelegationLimit.findMany>>[number];
const toLimit = (r: Row): Limit => ({
  id: r.id,
  scope: r.scope as Limit["scope"],
  role: r.role,
  userId: r.userId,
  maxAmount: r.maxAmount,
  maxDays: r.maxDays,
  blockedCategories: asList(r.blockedCategories),
  active: r.active,
  createdAt: r.createdAt,
});

const loadLimits = async () =>
  (await prisma.wfDelegationLimit.findMany({ where: { active: true } })).map(toLimit);

export async function limitFor(userId: string, role: string) {
  return pickLimit(await loadLimits(), { userId, role });
}

async function logBreaches(
  b: Breach[],
  i: {
    delegatorId: string;
    delegateId?: string;
    definitionId?: string | null;
    instanceId?: string;
    blocked: boolean;
  },
) {
  for (const x of b)
    await prisma.wfDelegationBreach.create({
      data: {
        delegatorId: i.delegatorId,
        delegateId: i.delegateId ?? null,
        definitionId: i.definitionId ?? null,
        instanceId: i.instanceId ?? null,
        rule: x.rule,
        detail: x.detail,
        blocked: i.blocked,
      },
    });
}

/** Called by createDelegation before the row is written. */
export async function assertDelegationAllowed(
  actor: Actor,
  i: { toUserId: string; definitionId?: string | null; startsAt: Date; endsAt: Date },
) {
  const limit = await limitFor(actor.id, actor.role);
  const def = i.definitionId
    ? await prisma.workflowDefinition.findUnique({
        where: { id: i.definitionId },
        select: { name: true, category: true },
      })
    : null;
  const breaches = checkNewDelegation(limit, {
    startsAt: i.startsAt,
    endsAt: i.endsAt,
    definitionCategory: def ? def.category : null,
    definitionName: def?.name,
  });
  if (!breaches.length) return;
  await logBreaches(breaches, {
    delegatorId: actor.id,
    delegateId: i.toUserId,
    definitionId: i.definitionId,
    blocked: true,
  });
  fail(403, breaches[0].detail);
}

/** Called by act() when a delegate decides for someone else. */
export async function assertDelegateWithinLimit(i: {
  delegatorId: string;
  delegateId: string;
  instanceId: string;
  definitionId: string;
  category: string;
  amount: number | null;
}) {
  const delegator = await prisma.user.findUnique({
    where: { id: i.delegatorId },
    select: { role: true },
  });
  if (!delegator) return;
  const limit = await limitFor(i.delegatorId, delegator.role as string);
  const breaches = checkDelegateAction(limit, { amount: i.amount, category: i.category });
  if (!breaches.length) return;
  await logBreaches(breaches, {
    delegatorId: i.delegatorId,
    delegateId: i.delegateId,
    definitionId: i.definitionId,
    instanceId: i.instanceId,
    blocked: true,
  });
  fail(403, `${breaches[0].detail} The named approver must decide it.`);
}

export async function listLimits() {
  const rows = await prisma.wfDelegationLimit.findMany({
    orderBy: [{ active: "desc" }, { createdAt: "desc" }],
    take: 200,
  });
  const names = await nameMap(rows.flatMap((r) => [r.userId, r.setById]));
  return rows.map((r) => ({
    id: r.id,
    scope: r.scope,
    appliesTo:
      r.scope === "default"
        ? "Everyone without a more specific limit"
        : r.scope === "role"
          ? (r.role ?? "").replace(/_/g, " ").toLowerCase()
          : (names.get(r.userId ?? "") ?? "Unknown user"),
    summary: describeLimit({
      maxAmount: r.maxAmount,
      maxDays: r.maxDays,
      blockedCategories: asList(r.blockedCategories),
    }),
    reason: r.reason,
    active: r.active,
    setBy: names.get(r.setById) ?? "Unknown user",
    createdAt: r.createdAt.toISOString(),
    supersededAt: r.supersededAt?.toISOString() ?? null,
  }));
}

export async function setLimit(actor: Actor, input: LimitInput) {
  const normal = { ...input, maxAmount: input.maxAmount ?? null, maxDays: input.maxDays ?? null };
  const bad = limitProblem(normal);
  if (bad) fail(400, bad);
  if (normal.scope === "user") {
    const u = await prisma.user.findFirst({
      where: { id: normal.userId as string, isActive: true },
      select: { id: true },
    });
    if (!u) fail(400, "Choose a person with an active account.");
  }
  const where = {
    active: true,
    scope: normal.scope,
    role: normal.scope === "role" ? normal.role : null,
    userId: normal.scope === "user" ? normal.userId : null,
  };
  const row = await prisma.$transaction(async (tx) => {
    await tx.wfDelegationLimit.updateMany({
      where,
      data: { active: false, supersededAt: new Date() },
    });
    return tx.wfDelegationLimit.create({
      data: {
        scope: normal.scope,
        role: where.role,
        userId: where.userId,
        maxAmount: normal.maxAmount,
        maxDays: normal.maxDays,
        blockedCategories: normal.blockedCategories,
        reason: normal.reason.trim(),
        setById: actor.id,
      },
    });
  });
  await audit(actor, "DELEGATION_LIMIT_SET", row.id, { scope: normal.scope });
  if (normal.scope === "user" && normal.userId)
    await notifyUsers(
      [normal.userId],
      "Delegation limit set",
      "A limit now applies to what you can delegate. Open Delegations to see it.",
    );
  return row;
}

export async function removeLimit(actor: Actor, id: string) {
  const row = await prisma.wfDelegationLimit.findUnique({ where: { id } });
  if (!row) fail(404, "Limit not found.");
  if (!row.active) fail(409, "This limit was already replaced or removed.");
  await prisma.wfDelegationLimit.update({
    where: { id },
    data: { active: false, supersededAt: new Date() },
  });
  await audit(actor, "DELEGATION_LIMIT_REMOVED", id, {});
  return { id, removed: true };
}

export async function breachLog(days = 90) {
  const rows = await prisma.wfDelegationBreach.findMany({
    where: { createdAt: { gte: new Date(Date.now() - days * 86_400_000) } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const names = await nameMap(rows.flatMap((r) => [r.delegatorId, r.delegateId]));
  return rows.map((r) => ({
    id: r.id,
    delegator: names.get(r.delegatorId) ?? "Unknown user",
    delegate: r.delegateId ? (names.get(r.delegateId) ?? "Unknown user") : "",
    rule: r.rule,
    detail: r.detail,
    blocked: r.blocked,
    at: r.createdAt.toISOString(),
  }));
}

export async function categoriesInUse() {
  const rows = await prisma.workflowDefinition.findMany({
    where: { supersededAt: null },
    select: { category: true },
    distinct: ["category"],
    orderBy: { category: "asc" },
  });
  return rows.map((r) => r.category);
}

export async function myLimit(actor: Actor) {
  const l = await limitFor(actor.id, actor.role);
  return { limit: l ? { summary: describeLimit(l), scope: l.scope } : null };
}
