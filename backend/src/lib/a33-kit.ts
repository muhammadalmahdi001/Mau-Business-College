// A33 — tiny shared helpers for the A33 services (error shape, audit line, in-app notification).
import { prisma } from "./prisma.js";
export const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};
export const audit = (
  userId: string | null,
  action: string,
  entityType: string,
  entityId: string,
  metadata?: Record<string, unknown>,
) =>
  prisma.auditLog
    .create({
      data: {
        userId,
        action,
        entityType,
        entityId,
        metadata: (metadata ?? undefined) as object | undefined,
      },
    })
    .catch(() => undefined);
export const notify = (userId: string, title: string, body: string) =>
  prisma.notification
    .create({ data: { userId, channel: "in_app", title, body, sentAt: new Date() } })
    .catch(() => undefined);
export const userIdOfStudent = async (studentId: string) =>
  (await prisma.student.findUnique({ where: { id: studentId }, select: { userId: true } }))
    ?.userId ?? null;
export const enrolledStudentIds = async (courseId: string): Promise<string[]> => {
  const c = await prisma.course.findUnique({ where: { id: courseId }, select: { unitId: true } });
  if (!c) return fail(404, "Course not found.");
  return (
    await prisma.enrollment.findMany({
      where: { unitId: c.unitId, status: { not: "withdrawn" } },
      select: { studentId: true },
    })
  ).map((e) => e.studentId);
};
import { canTeachCourse } from "./course-access.js";
const OFFICE_ROLES = ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"];
/** Loads an assignment and refuses unless the actor teaches its course (or is registry office). */
export async function teachingAssignment(
  actor: { id: string; role: string },
  assignmentId: string,
) {
  const a = await prisma.assignment.findUnique({ where: { id: assignmentId } });
  if (!a) return fail(404, "Assignment not found.");
  if (!OFFICE_ROLES.includes(actor.role) && !(await canTeachCourse(actor, a.courseId)))
    fail(403, "You don't teach this course.");
  return a;
}
export async function submissionWithAssignment(submissionId: string) {
  const s = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: { assignment: true },
  });
  if (!s || !s.assignment) return fail(404, "Submission not found.");
  return s as typeof s & { assignment: NonNullable<typeof s.assignment> };
}
export async function enrolledInAssignment(userId: string, courseId: string) {
  const st = await prisma.student.findUnique({ where: { userId }, select: { id: true } });
  const c = await prisma.course.findUnique({ where: { id: courseId }, select: { unitId: true } });
  if (
    !st ||
    !c ||
    !(await prisma.enrollment.findFirst({
      where: { studentId: st.id, unitId: c.unitId, status: { not: "withdrawn" } },
      select: { id: true },
    }))
  )
    fail(403, "Only enrolled students can do this.");
}
export const evidenceOf = async (id: string) => {
  const e = await prisma.competencyEvidence.findUnique({
    where: { id },
    include: { student: { select: { userId: true, programmeId: true } } },
  });
  return e ?? fail(404, "Evidence not found.");
};
export const questionOf = async (id: string) =>
  (await prisma.question.findUnique({ where: { id } })) ?? fail(404, "Question not found.");
/** Per-question candidate data for item analysis: each sitter's total score and whether they got this question right. */
export async function itemData(questionId: string) {
  const resp = await prisma.questionResponse.findMany({
    where: { questionId },
    select: {
      answerGiven: true,
      isCorrect: true,
      submission: { select: { id: true, score: true, studentUserId: true, assessmentId: true } },
    },
    take: 20_000,
  });
  return resp
    .filter((r) => r.submission.score !== null)
    .map((r) => ({
      total: r.submission.score as number,
      correct: r.isCorrect,
      answer: r.answerGiven,
      userId: r.submission.studentUserId,
      assessmentId: r.submission.assessmentId,
    }));
}
