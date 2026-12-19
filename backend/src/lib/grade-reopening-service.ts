// A32 GRD040 — reopening approved grades: requested with a reason, decided by a different authorised person, time-boxed to 7 days, and the normal approval path closes it.
import { prisma } from "./prisma.js";
import { reopenDecisionProblem, reopenOverdue, reopenRequestProblem } from "./grade-ops-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function requestReopen(assessmentId: string, reason: string, actorId: string) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { resultsApprovedAt: true },
  });
  if (!a) return fail(404, "Assessment not found.");
  const pending = !!(await prisma.gradeReopening.findFirst({
    where: { assessmentId, status: "pending" },
    select: { id: true },
  }));
  const bad = reopenRequestProblem({ reason, resultsApprovedAt: a.resultsApprovedAt, pending });
  if (bad) fail(409, bad);
  const row = await prisma.gradeReopening.create({
    data: { assessmentId, reason: reason.trim(), requestedById: actorId },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "GRADE_REOPEN_REQUESTED",
      entityType: "Assessment",
      entityId: assessmentId,
    },
  });
  return row;
}
export async function decideReopen(
  id: string,
  approve: boolean,
  note: string | null,
  actor: { id: string; role: string },
) {
  const r = await prisma.gradeReopening.findUnique({ where: { id } });
  if (!r) return fail(404, "Request not found.");
  const bad = reopenDecisionProblem(r, actor.id, actor.role, approve, note);
  if (bad) fail(409, bad);
  const now = new Date();
  if (approve)
    await prisma.assessment.update({
      where: { id: r.assessmentId },
      data: {
        resultsApprovedAt: null,
        resultsApprovedById: null,
        resultsSubmittedForApprovalAt: null,
        resultsSubmittedById: null,
        resultsPublished: false,
        resultsPublishedAt: null,
        resultsApprovalNote: `Reopened: ${r.reason}`.slice(0, 500),
      },
    });
  const row = await prisma.gradeReopening.update({
    where: { id },
    data: {
      status: approve ? "approved" : "rejected",
      decidedById: actor.id,
      decisionNote: note?.trim() || null,
      reopenedAt: approve ? now : null,
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actor.id,
      action: approve ? "GRADES_REOPENED" : "GRADE_REOPEN_REFUSED",
      entityType: "Assessment",
      entityId: r.assessmentId,
      metadata: { requestId: id },
    },
  });
  return row;
}
/** Marks reopenings closed once results are approved again, and reports ones left open too long. */
export async function sweepReopenings(now = new Date()) {
  const open = await prisma.gradeReopening.findMany({
    where: { status: "approved", closedAt: null },
    take: 200,
  });
  let closed = 0;
  const overdue: string[] = [];
  for (const r of open) {
    const a = await prisma.assessment.findUnique({
      where: { id: r.assessmentId },
      select: { resultsApprovedAt: true },
    });
    if (a?.resultsApprovedAt && r.reopenedAt && a.resultsApprovedAt > r.reopenedAt) {
      await prisma.gradeReopening.update({ where: { id: r.id }, data: { closedAt: now } });
      closed++;
    } else if (reopenOverdue(r, now)) overdue.push(r.assessmentId);
  }
  return { closed, overdue };
}
export async function listReopenings(status?: string) {
  return prisma.gradeReopening.findMany({
    where: status ? { status } : {},
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
