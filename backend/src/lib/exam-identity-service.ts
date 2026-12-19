// A33 EXM021 — identity verification at the exam: invigilator records the check; a mismatch blocks the candidate from starting until a later check is "verified". Wired into the take route.
import { prisma } from "./prisma.js";
import { identityProblem, identityStanding } from "./a33-registry-rules.js";
import { audit, fail } from "./a33-kit.js";
import { logExamAccess } from "./exam-access-log-service.js";

export async function recordIdentityCheck(
  input: {
    assessmentId: string;
    studentId: string;
    method: string;
    result: string;
    note?: string | null;
  },
  actorId: string,
) {
  const bad = identityProblem({
    method: input.method,
    result: input.result,
    note: input.note ?? null,
  });
  if (bad) fail(400, bad);
  if (!(await prisma.student.findUnique({ where: { id: input.studentId }, select: { id: true } })))
    fail(404, "Student not found.");
  const row = await prisma.examIdentityCheck.create({
    data: { ...input, note: input.note?.trim() || null, checkedById: actorId },
  });
  await logExamAccess({
    assessmentId: input.assessmentId,
    userId: actorId,
    kind: `identity_${input.result}`,
    detail: input.studentId,
  });
  await audit(actorId, "EXAM_IDENTITY_CHECKED", "ExamIdentityCheck", row.id, {
    result: input.result,
  });
  return row;
}
export async function identityStatus(assessmentId: string, studentId: string) {
  const checks = await prisma.examIdentityCheck.findMany({
    where: { assessmentId, studentId },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  return { standing: identityStanding(checks), checks };
}
/** Take-route gate: refuse when the latest check is a mismatch or "unable". Candidates never checked are not blocked (checking is the invigilator's duty, not a precondition). */
export async function identityBlock(assessmentId: string, userId: string): Promise<string | null> {
  const s = await prisma.student.findUnique({ where: { userId }, select: { id: true } });
  if (!s) return null;
  const { standing } = await identityStatus(assessmentId, s.id);
  return standing === "blocked"
    ? "Your identity could not be confirmed. Please see the chief invigilator before you start."
    : null;
}
export const identityRoll = (assessmentId: string) =>
  prisma.examIdentityCheck.findMany({
    where: { assessmentId },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
