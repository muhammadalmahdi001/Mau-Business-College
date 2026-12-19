// A33 ASN028 — submission withdrawal: before the deadline and before marking a student can take a hand-in back; it returns to draft (text kept) and the withdrawal is recorded.
import { prisma } from "./prisma.js";
import { withdrawalProblem } from "./a33-assignment-rules.js";
import { audit, fail, submissionWithAssignment } from "./a33-kit.js";

export async function withdrawSubmission(submissionId: string, reason: string, userId: string) {
  const s = await submissionWithAssignment(submissionId);
  if (s.studentUserId !== userId) fail(403, "This is not your submission.");
  const before = await prisma.assignmentWithdrawal.count({
    where: { assignmentId: s.assignment.id, studentUserId: userId },
  });
  const bad = withdrawalProblem({
    graded: s.gradedAt !== null,
    isDraft: s.isDraft,
    reason,
    cutoffAt: s.assignment.cutoffAt,
    dueAt: s.assignment.dueAt,
    now: new Date(),
    withdrawnBefore: before,
  });
  if (bad) fail(409, bad);
  await prisma.$transaction([
    prisma.submission.update({
      where: { id: submissionId },
      data: { isDraft: true, isLate: false, lateMinutes: null, latePenaltyPct: null },
    }),
    prisma.assignmentWithdrawal.create({
      data: {
        submissionId,
        assignmentId: s.assignment.id,
        studentUserId: userId,
        reason: reason.trim(),
      },
    }),
  ]);
  await audit(userId, "ASSIGNMENT_SUBMISSION_WITHDRAWN", "Submission", submissionId);
  return { ok: true, status: "draft" };
}
export const withdrawalsFor = (assignmentId: string) =>
  prisma.assignmentWithdrawal.findMany({
    where: { assignmentId },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
