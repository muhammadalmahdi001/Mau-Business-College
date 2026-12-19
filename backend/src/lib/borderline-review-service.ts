// A32 GRD033 — marks just under the pass mark are surfaced for a documented keep/raise decision (raise only up to the pass mark).
import { prisma } from "./prisma.js";
import { borderlineDecisionProblem, isBorderline } from "./grade-ops-rules.js";
import { getPassMarkPercent } from "./settings.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function candidates(assessmentId: string) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { totalMarks: true, passMarkPercent: true },
  });
  if (!a) return fail(404, "Assessment not found.");
  const passPct = a.passMarkPercent ?? (await getPassMarkPercent());
  const subs = await prisma.submission.findMany({
    where: { assessmentId, score: { not: null }, isDraft: false },
    select: { id: true, studentUserId: true, score: true },
    take: 5000,
  });
  const reviewed = new Set(
    (
      await prisma.borderlineReview.findMany({
        where: { assessmentId },
        select: { submissionId: true },
      })
    ).map((r) => r.submissionId),
  );
  return {
    passPercent: passPct,
    items: subs
      .filter((s) => isBorderline(s.score, a.totalMarks, passPct))
      .map((s) => ({ ...s, reviewed: reviewed.has(s.id) })),
  };
}
export async function reviewBorderline(
  submissionId: string,
  input: { decision: string; newScore?: number | null; note: string },
  actorId: string,
) {
  const sub = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: {
      id: true,
      score: true,
      studentUserId: true,
      assessmentId: true,
      assessment: { select: { totalMarks: true, passMarkPercent: true, resultsApprovedAt: true } },
    },
  });
  if (!sub || !sub.assessment || !sub.assessmentId || sub.score === null)
    return fail(404, "Graded assessment submission not found.");
  if (await prisma.borderlineReview.findUnique({ where: { submissionId }, select: { id: true } }))
    fail(409, "This mark has already been reviewed.");
  const passPct = sub.assessment.passMarkPercent ?? (await getPassMarkPercent());
  if (!isBorderline(sub.score, sub.assessment.totalMarks, passPct))
    fail(409, "This mark is not in the borderline range.");
  const bad = borderlineDecisionProblem(
    input,
    sub.score,
    sub.assessment.totalMarks,
    passPct,
    !!sub.assessment.resultsApprovedAt,
  );
  if (bad) fail(400, bad);
  const row = await prisma.borderlineReview.create({
    data: {
      submissionId,
      assessmentId: sub.assessmentId,
      studentUserId: sub.studentUserId,
      originalScore: sub.score,
      decision: input.decision,
      newScore: input.decision === "raise" ? input.newScore! : null,
      reviewerId: actorId,
      note: input.note.trim(),
    },
  });
  if (input.decision === "raise")
    await prisma.submission.update({
      where: { id: submissionId },
      data: { score: input.newScore!, gradedById: actorId, gradedAt: new Date() },
    });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "BORDERLINE_REVIEWED",
      entityType: "Submission",
      entityId: submissionId,
      metadata: { decision: input.decision, from: sub.score, to: input.newScore ?? null },
    },
  });
  return row;
}
