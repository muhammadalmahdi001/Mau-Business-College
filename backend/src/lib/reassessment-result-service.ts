// A32 GRD037 — reassessment marks are recorded beside the original; the final mark is the better of the two, optionally capped at the pass mark.
import { prisma } from "./prisma.js";
import { reassessmentProblem, reassessmentScore } from "./grade-ops-rules.js";
import { getPassMarkPercent } from "./settings.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function recordReassessment(
  input: { assessmentId: string; studentUserId: string; attemptScore: number; capAtPass?: boolean },
  actorId: string,
) {
  const a = await prisma.assessment.findUnique({
    where: { id: input.assessmentId },
    select: { totalMarks: true, passMarkPercent: true, resultsApprovedAt: true },
  });
  if (!a) return fail(404, "Assessment not found.");
  const passPct = a.passMarkPercent ?? (await getPassMarkPercent());
  const orig = await prisma.submission.findFirst({
    where: {
      assessmentId: input.assessmentId,
      studentUserId: input.studentUserId,
      score: { not: null },
    },
    orderBy: { submittedAt: "asc" },
    select: { score: true },
  });
  const originalScore = orig?.score ?? null;
  const bad = reassessmentProblem(
    { attemptScore: input.attemptScore, total: a.totalMarks, originalScore, passPct },
    !!a.resultsApprovedAt,
  );
  if (bad) fail(400, bad);
  const { finalScore, capped } = reassessmentScore({
    originalScore,
    attemptScore: input.attemptScore,
    total: a.totalMarks,
    passPct,
    capAtPass: input.capAtPass !== false,
  });
  const attemptNo =
    (await prisma.reassessmentResult.count({
      where: { assessmentId: input.assessmentId, studentUserId: input.studentUserId },
    })) + 2;
  const row = await prisma.reassessmentResult.create({
    data: {
      assessmentId: input.assessmentId,
      studentUserId: input.studentUserId,
      originalScore,
      attemptScore: input.attemptScore,
      finalScore,
      capped,
      attemptNo,
      recordedById: actorId,
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "REASSESSMENT_RECORDED",
      entityType: "Assessment",
      entityId: input.assessmentId,
      metadata: { studentUserId: input.studentUserId, finalScore, capped },
    },
  });
  return row;
}
export async function listReassessments(assessmentId: string) {
  return prisma.reassessmentResult.findMany({
    where: { assessmentId },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
}
