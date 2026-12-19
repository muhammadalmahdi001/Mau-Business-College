// A40 APL011 — loads the facts a conflict-of-interest decision needs for one appeal and reviewer.
import { prisma } from "./prisma.js";
import { conflictReasons } from "./a40-apl-rules.js";
export async function conflictsFor(appealId: string, reviewerId: string) {
  const a = await prisma.appeal.findUnique({
    where: { id: appealId },
    select: {
      id: true,
      studentId: true,
      submissionId: true,
      assessmentId: true,
      assignmentId: true,
      student: { select: { userId: true } },
    },
  });
  if (!a) return null;
  const sub = a.submissionId
      ? await prisma.submission.findUnique({
          where: { id: a.submissionId },
          select: {
            gradedById: true,
            assessment: { select: { courseId: true } },
            assignment: { select: { courseId: true } },
          },
        })
      : null,
    courseId = sub?.assessment?.courseId ?? sub?.assignment?.courseId ?? null;
  const [course, co, link, earlier] = await Promise.all([
    courseId
      ? prisma.course.findUnique({
          where: { id: courseId },
          select: { trainer: { select: { userId: true } } },
        })
      : null,
    courseId
      ? prisma.courseTrainer.findMany({
          where: { courseId },
          select: { trainer: { select: { userId: true } } },
          take: 20,
        })
      : [],
    prisma.guardianLink.count({
      where: { guardianUserId: reviewerId, studentUserId: a.student.userId, revokedAt: null },
    }),
    prisma.appeal.findMany({
      where: {
        studentId: a.studentId,
        id: { not: a.id },
        status: "decided",
        ...(a.assessmentId
          ? { assessmentId: a.assessmentId }
          : a.assignmentId
            ? { assignmentId: a.assignmentId }
            : { id: "none" }),
      },
      select: { decidedById: true },
      take: 10,
    }),
  ]);
  return {
    reasons: conflictReasons({
      reviewerId,
      studentUserId: a.student.userId,
      markerUserId: sub?.gradedById ?? null,
      courseTrainerUserIds: [course?.trainer?.userId, ...co.map((c) => c.trainer.userId)].filter(
        (x): x is string => !!x,
      ),
      guardianOfStudent: link > 0,
      earlierDeciderIds: earlier.map((e) => e.decidedById).filter((x): x is string => !!x),
    }),
  };
}
