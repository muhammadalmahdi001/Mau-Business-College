// A31 ACL004-008/011/012/020/022/023/024/028 — grants, approvals, reviews, effective permissions, denial tracking.
import { prisma } from "./prisma.js";
import { noInheritIds } from "./access-inheritance-service.js"; // A32 ACL013
import { loadDenyRules } from "./access-deny-rule-service.js"; // A32 ACL014
import { delegatedGrantsFor } from "./access-delegation-service.js"; // A32 ACL015
import { emergencyGrantsFor } from "./access-emergency-service.js"; // A32 ACL030
import { deniedBy } from "./access-ops-rules.js"; // A32 ACL014
import * as R from "./access-scope-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};
const toGrant = (g: any): R.Grant => g;

/** Walks up from a target to the scopes above it (assessment → course → unit → programme; content/lesson → course → unit → programme). */
export async function ancestryOf(
  type: R.ScopeType,
  id: string,
  studentUserId?: string | null,
): Promise<R.Ancestry> {
  const base = await ancestryBase(type, id);
  if (!studentUserId) return base;
  // A32 ACL005: cohort = Student.intake. A cohort grant covers any target reached on behalf of a student in that intake.
  const st = await prisma.student.findUnique({
    where: { userId: studentUserId },
    select: { intake: true, programmeId: true },
  });
  return st
    ? { ...base, cohort: st.intake, ...(base.programme ? {} : { programme: st.programmeId }) }
    : base;
}

async function ancestryBase(type: R.ScopeType, id: string): Promise<R.Ancestry> {
  const fromUnit = async (unitId: string): Promise<R.Ancestry> => {
    const u = await prisma.unit.findUnique({
      where: { id: unitId },
      select: { id: true, programmeId: true },
    });
    return u ? { unit: u.id, programme: u.programmeId } : {};
  };
  if (type === "unit")
    return fromUnit(id).then(({ programme }) => (programme ? { programme } : {}));
  if (type === "assessment") {
    const a = await prisma.assessment.findUnique({
      where: { id },
      select: { course: { select: { unitId: true } } },
    });
    if (a) return fromUnit(a.course.unitId);
    // A32: assignments are graded under the same "assessment" scope, so an assignment id resolves through its course too.
    const asg = await prisma.assignment.findUnique({
      where: { id },
      select: { course: { select: { unitId: true } } },
    });
    return asg ? fromUnit(asg.course.unitId) : {};
  }
  if (type === "content") {
    const l = await prisma.lesson.findUnique({
      where: { id },
      select: { module: { select: { course: { select: { unitId: true } } } } },
    });
    return l ? fromUnit(l.module.course.unitId) : {};
  }
  return {};
}

async function activeGrants(userId: string) {
  const own = (
    await prisma.accessGrant.findMany({
      where: { userId, status: { in: ["active", "pending_approval"] } },
      take: 500,
    })
  ).map(toGrant);
  // A32 ACL015/ACL030: access held through a delegation or an emergency authorisation counts like any other grant while it lasts.
  return [...own, ...(await delegatedGrantsFor(userId)), ...(await emergencyGrantsFor(userId))];
}
/** Every grant that currently counts for this user (own, delegated, emergency) — for explainers and reports. */
export const listAllGrants = activeGrants;

export async function createGrant(
  input: {
    userId: string;
    scopeType: string;
    scopeId: string;
    permission: string;
    expiresAt?: Date | null;
    note?: string | null;
  },
  actorId: string,
) {
  const now = new Date();
  const bad = R.checkGrant(input, now);
  if (bad) fail(400, bad);
  if (!(await prisma.user.findUnique({ where: { id: input.userId }, select: { id: true } })))
    fail(400, "That person does not exist.");
  const existing = await activeGrants(input.userId);
  const clash = R.dutyConflict(existing, input, now);
  if (clash) fail(409, clash);
  if (
    existing.some(
      (g) =>
        g.scopeType === input.scopeType &&
        g.scopeId === input.scopeId &&
        g.permission === input.permission &&
        R.isActive(g, now),
    )
  )
    fail(409, "They already have this access.");
  const pending = R.needsApproval(input.scopeType, input.permission);
  const row = await prisma.accessGrant.create({
    data: {
      userId: input.userId,
      scopeType: input.scopeType,
      scopeId: input.scopeId,
      permission: input.permission,
      expiresAt: input.expiresAt ?? null,
      note: input.note?.trim() || null,
      grantedById: actorId,
      status: pending ? "pending_approval" : "active",
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: pending ? "ACCESS_GRANT_REQUESTED" : "ACCESS_GRANTED",
      entityType: "AccessGrant",
      entityId: row.id,
    },
  });
  return row;
}

export async function decide(grantId: string, approve: boolean, actorId: string) {
  const g = await prisma.accessGrant.findUnique({ where: { id: grantId } });
  if (!g) fail(404, "Grant not found.");
  const no = R.canApprove(g as any, actorId);
  if (no) fail(g!.status !== "pending_approval" ? 409 : 403, no);
  const row = await prisma.accessGrant.update({
    where: { id: grantId },
    data: approve
      ? { status: "active", approvedById: actorId }
      : { status: "rejected", approvedById: actorId, revokedAt: new Date() },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: approve ? "ACCESS_GRANT_APPROVED" : "ACCESS_GRANT_REJECTED",
      entityType: "AccessGrant",
      entityId: grantId,
    },
  });
  return row;
}

export async function revoke(grantId: string, actorId: string) {
  const g = await prisma.accessGrant.findUnique({ where: { id: grantId } });
  if (!g || g.status === "revoked") fail(404, "Grant not found.");
  await prisma.accessGrant.update({
    where: { id: grantId },
    data: { status: "revoked", revokedAt: new Date() },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ACCESS_GRANT_REVOKED",
      entityType: "AccessGrant",
      entityId: grantId,
    },
  });
  return { ok: true };
}

export async function listGrants(filter: { userId?: string; status?: string }) {
  const rows = await prisma.accessGrant.findMany({
    where: {
      ...(filter.userId ? { userId: filter.userId } : {}),
      ...(filter.status ? { status: filter.status } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.userId))] } },
    select: { id: true, email: true },
  });
  const m = new Map(users.map((u) => [u.id, u.email]));
  return rows.map((r) => ({ ...r, email: m.get(r.userId) ?? "" }));
}

export async function effective(userId: string) {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, role: true },
  });
  if (!u) fail(404, "User not found.");
  const all = (await prisma.accessGrant.findMany({ where: { userId }, take: 500 })).map(toGrant);
  return { email: u!.email, ...R.effectiveSummary(u!.role, all, new Date()) };
}

export async function reviewQueue() {
  const rows = (await prisma.accessGrant.findMany({ where: { status: "active" }, take: 1000 })).map(
    toGrant,
  );
  const due = R.dueForReview(rows, new Date());
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(due.map((d) => d.userId))] } },
    select: { id: true, email: true },
  });
  const m = new Map(users.map((u) => [u.id, u.email]));
  return due.map((d) => ({ ...d, email: m.get(d.userId) ?? "" }));
}

/** Recertify keeps the grant; revoke removes it. A reviewer cannot recertify their own access. */
export async function reviewGrant(grantId: string, keep: boolean, actorId: string) {
  const g = await prisma.accessGrant.findUnique({ where: { id: grantId } });
  if (!g || g.status !== "active") fail(404, "Grant not found.");
  if (g!.userId === actorId) fail(403, "You cannot review your own access.");
  if (!keep) return revoke(grantId, actorId);
  await prisma.accessGrant.update({
    where: { id: grantId },
    data: { lastReviewedAt: new Date(), lastReviewedById: actorId },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ACCESS_GRANT_RECERTIFIED",
      entityType: "AccessGrant",
      entityId: grantId,
    },
  });
  return { ok: true };
}

/** Non-throwing check for route handlers: returns a message when the user's grants do not cover the target, else null.
 *  Unrestricted users (no grants) pass. Denials are logged for the burst detector (ACL024). `studentUserId` adds cohort ancestry. */
export async function scopeProblem(
  userId: string,
  type: R.ScopeType,
  id: string,
  need: R.Permission,
  studentUserId?: string | null,
): Promise<string | null> {
  const grants = await activeGrants(userId);
  const denyRules = await loadDenyRules(userId);
  if (grants.length === 0 && denyRules.length === 0) return null;
  const target = { type, id, ancestry: await ancestryOf(type, id, studentUserId) };
  // A32 ACL014: an explicit denial beats every grant and the role default.
  const ok =
    !deniedBy(denyRules, target, need, new Date()) &&
    (grants.length === 0 ||
      R.allows(grants, new Date(), target, need, { noInherit: await noInheritIds(userId) }));
  if (ok) return null;
  await prisma.accessDenial
    .create({ data: { userId, scopeType: type, scopeId: id, needed: need } })
    .catch(() => undefined);
  return R.denialMessage(type, need);
}
/** Use inside a service: throws 403 (and logs the denial) when the user's grants do not allow it. Unrestricted users pass. */
export async function assertScope(
  userId: string,
  type: R.ScopeType,
  id: string,
  need: R.Permission,
  studentUserId?: string | null,
) {
  const problem = await scopeProblem(userId, type, id, need, studentUserId);
  if (problem) fail(403, problem);
}
export async function scopedIds(userId: string, type: R.ScopeType): Promise<string[] | null> {
  return R.scopeFilter(await activeGrants(userId), new Date(), type);
}

export async function denialBursts(hours = 24) {
  const rows = await prisma.accessDenial.findMany({
    where: {
      createdAt: { gte: new Date(Date.now() - Math.max(1, Math.min(hours, 168)) * 3_600_000) },
    },
    select: { userId: true, createdAt: true },
    take: 5000,
  });
  const bursts = R.unauthorizedBursts(rows.map((r) => ({ userId: r.userId, at: r.createdAt })));
  const users = await prisma.user.findMany({
    where: { id: { in: bursts.map((b) => b.userId) } },
    select: { id: true, email: true },
  });
  const m = new Map(users.map((u) => [u.id, u.email]));
  return bursts.map((b) => ({ ...b, email: m.get(b.userId) ?? "" }));
}
