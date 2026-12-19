// A45 INT017 — case confidentiality: only the assigned reviewer, people granted need-to-know access, and administrators see a case in full; the learner sees their own case; registry and QA see a summary without names or details; every look, allowed or refused, is logged and refused callers are told the case does not exist.
import { prisma } from "./prisma.js";
import { grantProblem, redactCase, accessLevel } from "./a45-int-rules.js";
import {
  fail,
  audit,
  notify,
  caseCtx,
  levelOf,
  logAccess,
  mustCaseStaff,
  mustViewInt,
  bounded,
  type Actor,
} from "./a45-int-kit.js";

export async function grant(actor: Actor, caseId: string, userId: string, reason: string) {
  const c = await caseCtx(caseId);
  if (actor.role !== "SUPER_ADMIN" && c.assignedToId !== actor.id)
    fail(403, "Only the assigned reviewer or an administrator can share a case.");
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  const bad = grantProblem({
    granteeRole: u?.role ?? null,
    granteeUserId: userId,
    studentUserId: c.studentUserId,
    reason,
  });
  if (bad) fail(400, bad);
  const hit = await prisma.a45IntCaseAccess.findFirst({
    where: { caseId, userId, revokedAt: null },
  });
  if (hit) return hit;
  const row = await prisma.a45IntCaseAccess.create({
    data: { caseId, userId, grantedById: actor.id, reason: reason.trim() },
  });
  await prisma.integrityCaseEvent.create({
    data: { caseId, actorId: actor.id, action: "access_granted", note: userId },
  });
  await audit(actor.id, "int.case.grant", "A45IntCaseAccess", row.id, { caseId, userId });
  await notify(
    userId,
    "You were given access to a confidential case",
    "Handle it on a need-to-know basis. Your access is logged.",
  ).catch(() => undefined);
  return row;
}
export async function revoke(actor: Actor, caseId: string, userId: string) {
  const c = await caseCtx(caseId);
  if (actor.role !== "SUPER_ADMIN" && c.assignedToId !== actor.id)
    fail(403, "Only the assigned reviewer or an administrator can withdraw access.");
  const r = await prisma.a45IntCaseAccess.updateMany({
    where: { caseId, userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (!r.count) return fail(404, "That person has no access.");
  await prisma.integrityCaseEvent.create({
    data: { caseId, actorId: actor.id, action: "access_revoked", note: userId },
  });
  await audit(actor.id, "int.case.revoke", "A45IntCaseAccess", caseId, { userId });
  return { revoked: true };
}
export async function grants(actor: Actor, caseId: string) {
  const c = await caseCtx(caseId);
  if (levelOf(actor, c) !== "full") {
    await logAccess(actor.id, caseId, "grants.list", false);
    return fail(404, "Case not found.");
  }
  await logAccess(actor.id, caseId, "grants.list", true);
  return prisma.a45IntCaseAccess.findMany({
    where: { caseId },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}
/** One case, shaped for the caller's level. */
export async function view(actor: Actor, caseId: string) {
  const c = await caseCtx(caseId);
  const level = levelOf(actor, c);
  await logAccess(actor.id, caseId, "case.view", level !== "none");
  const red = redactCase({ ...c, description: c.description }, level);
  if (!red) return fail(404, "Case not found.");
  return level === "full" ? { ...red, studentName: c.studentName } : red;
}
/** Cases the caller may see, each reduced to their level. */
export async function visible(actor: Actor, mineOnly = false) {
  const cs = await prisma.integrityCase.findMany({
    where: mineOnly ? { assignedToId: actor.id } : undefined,
    include: { student: { select: { userId: true, fullName: true, studentNumber: true } } },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  const ids = cs.map((c) => c.id);
  const [grants, opened] = await Promise.all([
    prisma.a45IntCaseAccess.findMany({
      where: { caseId: { in: ids }, revokedAt: null },
      select: { caseId: true, userId: true },
    }),
    prisma.integrityCaseEvent.findMany({
      where: { caseId: { in: ids }, action: "opened" },
      select: { caseId: true, actorId: true },
    }),
  ]);
  const out = [];
  for (const c of cs) {
    const level = accessLevel({
      role: actor.role,
      userId: actor.id,
      studentUserId: c.student.userId ?? null,
      assignedToId: c.assignedToId,
      grantedUserIds: grants.filter((g) => g.caseId === c.id).map((g) => g.userId),
      openedById: opened.find((o) => o.caseId === c.id)?.actorId ?? null,
    });
    const red = redactCase(c, level);
    if (red) out.push(level === "full" ? { ...red, student: c.student } : red);
  }
  await logAccess(actor.id, null, "case.list", true);
  return out;
}
export async function accessLog(actor: Actor, caseId: string | null, limit = 100) {
  mustViewInt(actor);
  return prisma.a45IntAccessLog.findMany({
    where: caseId ? { caseId } : undefined,
    orderBy: { createdAt: "desc" },
    take: bounded(limit, 100, 1, 500),
  });
}
export async function refusals(actor: Actor, days = 30, now = new Date()) {
  mustCaseStaff(actor);
  return prisma.a45IntAccessLog.findMany({
    where: {
      allowed: false,
      createdAt: { gte: new Date(now.getTime() - bounded(days, 30, 1, 366) * 86_400_000) },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
