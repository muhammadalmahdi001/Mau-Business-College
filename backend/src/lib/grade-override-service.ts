// A32 GRD014 — grade overrides: only certain roles, capped per role, larger changes need a second person; applied with a full audit.
import { prisma } from "./prisma.js";
import {
  overrideDecisionProblem,
  overrideNeedsApproval,
  overrideProblem,
} from "./grade-ops-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

async function apply(submissionId: string, newScore: number, actorId: string) {
  await prisma.submission.update({
    where: { id: submissionId },
    data: { score: newScore, gradedById: actorId, gradedAt: new Date() },
  });
}
export async function requestOverride(
  input: { submissionId: string; newScore: number; reason: string },
  actor: { id: string; role: string },
) {
  const sub = await prisma.submission.findUnique({
    where: { id: input.submissionId },
    select: {
      id: true,
      score: true,
      assessment: { select: { totalMarks: true, resultsApprovedAt: true } },
      assignment: { select: { totalMarks: true } },
    },
  });
  if (!sub) return fail(404, "Submission not found.");
  const total = sub.assessment?.totalMarks ?? sub.assignment?.totalMarks ?? 0;
  const bad = overrideProblem({
    role: actor.role,
    oldScore: sub.score,
    newScore: input.newScore,
    totalMarks: total,
    reason: input.reason,
    resultsApproved: !!sub.assessment?.resultsApprovedAt,
  });
  if (bad) fail(400, bad);
  const needs = overrideNeedsApproval(actor.role, sub.score, input.newScore, total);
  const row = await prisma.gradeOverride.create({
    data: {
      submissionId: sub.id,
      oldScore: sub.score,
      newScore: input.newScore,
      reason: input.reason.trim(),
      requestedById: actor.id,
      status: needs ? "pending" : "approved",
      decidedById: needs ? null : actor.id,
      decidedAt: needs ? null : new Date(),
    },
  });
  if (!needs) await apply(sub.id, input.newScore, actor.id);
  await prisma.auditLog.create({
    data: {
      userId: actor.id,
      action: needs ? "GRADE_OVERRIDE_REQUESTED" : "GRADE_OVERRIDDEN",
      entityType: "Submission",
      entityId: sub.id,
      metadata: { from: sub.score, to: input.newScore },
    },
  });
  return { ...row, needsApproval: needs };
}
export async function decideOverride(
  id: string,
  approve: boolean,
  note: string | null,
  actor: { id: string; role: string },
) {
  const r = await prisma.gradeOverride.findUnique({ where: { id } });
  if (!r) return fail(404, "Override not found.");
  const bad = overrideDecisionProblem(r, actor.id, actor.role, approve, note);
  if (bad) fail(409, bad);
  const sub = await prisma.submission.findUnique({
    where: { id: r.submissionId },
    select: { assessment: { select: { resultsApprovedAt: true } } },
  });
  if (approve && sub?.assessment?.resultsApprovedAt)
    fail(409, "Results were approved in the meantime. Reopen the grades first.");
  if (approve) await apply(r.submissionId, r.newScore, actor.id);
  const row = await prisma.gradeOverride.update({
    where: { id },
    data: {
      status: approve ? "approved" : "rejected",
      decidedById: actor.id,
      decisionNote: note?.trim() || null,
      decidedAt: new Date(),
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actor.id,
      action: approve ? "GRADE_OVERRIDE_APPROVED" : "GRADE_OVERRIDE_REFUSED",
      entityType: "Submission",
      entityId: r.submissionId,
      metadata: { overrideId: id },
    },
  });
  return row;
}
export async function listOverrides(status?: string) {
  return prisma.gradeOverride.findMany({
    where: status ? { status } : {},
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
