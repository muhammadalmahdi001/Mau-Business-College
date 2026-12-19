// A33 EXM013 — candidate-specific question sets: draw a balanced set per candidate from the paper's pool, or set one by hand. resolveQuizQuestions applies it for take, submit and timed-out marking.
import { prisma } from "./prisma.js";
import { applySet, assignSets, candidateSetProblem } from "./a33-exam-rules.js";
import { audit, fail } from "./a33-kit.js";

async function poolOf(assessmentId: string) {
  return (
    await prisma.assessmentQuestion.findMany({
      where: { assessmentId },
      select: { questionId: true },
    })
  ).map((q) => q.questionId);
}
export async function generateSets(
  assessmentId: string,
  size: number,
  seed: string,
  actorId: string,
) {
  const pool = await poolOf(assessmentId);
  if (!pool.length) fail(409, "The paper has no linked questions to draw from.");
  if (!Number.isInteger(size) || size < 1 || size > pool.length)
    fail(400, `Each set must have between 1 and ${pool.length} questions.`);
  if (await prisma.submission.count({ where: { assessmentId } }))
    fail(409, "Candidates have already submitted; sets can no longer be changed.");
  const regs = await prisma.examRegistration.findMany({
    where: { assessmentId, status: { in: ["registered", "ineligible"] } },
    select: { studentId: true },
  });
  const users = await prisma.student.findMany({
    where: { id: { in: regs.map((r) => r.studentId) } },
    select: { userId: true },
  });
  if (!users.length) fail(409, "No candidates are registered yet.");
  const sets = assignSets(
    pool,
    users.map((u) => u.userId),
    size,
    `${assessmentId}:${seed}`,
  );
  await prisma.$transaction([
    prisma.examCandidateSet.deleteMany({ where: { assessmentId } }),
    prisma.examCandidateSet.createMany({
      data: [...sets].map(([studentUserId, ids]) => ({
        assessmentId,
        studentUserId,
        questionIds: ids as unknown as object,
        assignedById: actorId,
      })),
    }),
  ]);
  await audit(actorId, "EXAM_CANDIDATE_SETS_GENERATED", "Assessment", assessmentId, {
    candidates: users.length,
    size,
  });
  return { candidates: users.length, size, poolSize: pool.length };
}
export async function setCandidateSet(
  assessmentId: string,
  studentUserId: string,
  questionIds: string[],
  actorId: string,
) {
  const bad = candidateSetProblem(questionIds, await poolOf(assessmentId));
  if (bad) fail(400, bad);
  if (await prisma.submission.count({ where: { assessmentId, studentUserId } }))
    fail(409, "This candidate has already submitted.");
  const row = await prisma.examCandidateSet.upsert({
    where: { assessmentId_studentUserId: { assessmentId, studentUserId } },
    create: {
      assessmentId,
      studentUserId,
      questionIds: questionIds as unknown as object,
      assignedById: actorId,
    },
    update: { questionIds: questionIds as unknown as object, assignedById: actorId },
  });
  await audit(actorId, "EXAM_CANDIDATE_SET_ASSIGNED", "ExamCandidateSet", row.id);
  return row;
}
export async function clearSets(assessmentId: string, actorId: string) {
  if (await prisma.submission.count({ where: { assessmentId } }))
    fail(409, "Candidates have already submitted.");
  const r = await prisma.examCandidateSet.deleteMany({ where: { assessmentId } });
  await audit(actorId, "EXAM_CANDIDATE_SETS_CLEARED", "Assessment", assessmentId, {
    removed: r.count,
  });
  return { removed: r.count };
}
export async function listSets(assessmentId: string) {
  return prisma.examCandidateSet.findMany({ where: { assessmentId }, take: 2000 });
}
/** Hook used by resolveQuizQuestions: keeps only (and orders) the candidate's own questions when a set exists. */
export async function applyCandidateSet<T extends { id: string }>(
  assessmentId: string,
  studentUserId: string | undefined,
  questions: T[],
): Promise<T[]> {
  if (!studentUserId) return questions;
  const row = await prisma.examCandidateSet
    .findUnique({
      where: { assessmentId_studentUserId: { assessmentId, studentUserId } },
      select: { questionIds: true },
    })
    .catch(() => null);
  return applySet(
    questions,
    row && Array.isArray(row.questionIds) ? (row.questionIds as string[]) : null,
  );
}
