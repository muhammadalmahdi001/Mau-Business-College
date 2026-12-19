// A34 STU045 — course completion summary: per course, how much of the lessons, assignments and assessments the learner has finished, attendance, average result, certificate status and the single next step.
import { prisma } from "./prisma.js";
import { completionSummary, type CourseFacts } from "./a34-stu-rules.js";
import { fail, myCourses } from "./a34-kit.js";

async function facts(studentId: string, userId: string, courseId: string): Promise<CourseFacts> {
  const lessons = await prisma.lesson.findMany({
    where: { module: { courseId }, isPublished: true },
    select: { id: true },
    take: 3000,
  });
  const [done, assignments, assessments, att, cert, req] = await Promise.all([
    prisma.lessonProgress.count({
      where: { studentId, lessonId: { in: lessons.map((l) => l.id) } },
    }),
    prisma.assignment.findMany({
      where: { courseId, status: "PUBLISHED" },
      select: { id: true, totalMarks: true },
      take: 300,
    }),
    prisma.assessment.findMany({
      where: { courseId, isDraft: false },
      select: { id: true },
      take: 300,
    }),
    prisma.attendanceRecord.findMany({
      where: { studentId, courseId },
      select: { present: true },
      take: 3000,
    }),
    prisma.courseCertificate.findUnique({
      where: { courseId_studentId: { courseId, studentId } },
      select: { revoked: true },
    }),
    prisma.certificateIssueRequest.findFirst({
      where: { courseId, studentId, status: "pending" },
      select: { id: true },
    }),
  ]);
  const subs = await prisma.submission.findMany({
    where: {
      studentUserId: userId,
      OR: [
        { assignmentId: { in: assignments.map((a) => a.id) } },
        { assessmentId: { in: assessments.map((a) => a.id) } },
      ],
      isDraft: false,
    },
    select: { assignmentId: true, assessmentId: true, gradedAt: true, score: true },
  });
  const gradedA = new Set(
    subs.filter((s) => s.assignmentId && s.gradedAt).map((s) => s.assignmentId),
  );
  const doneAs = new Set(subs.filter((s) => s.assessmentId).map((s) => s.assessmentId));
  const pcts = subs
    .filter((s) => s.assignmentId && s.gradedAt && s.score !== null)
    .map(
      (s) => (s.score! / (assignments.find((a) => a.id === s.assignmentId)?.totalMarks || 1)) * 100,
    );
  return {
    lessonsDone: done,
    lessonsTotal: lessons.length,
    assignmentsGraded: gradedA.size,
    assignmentsTotal: assignments.length,
    assessmentsDone: doneAs.size,
    assessmentsTotal: assessments.length,
    attendancePercent: att.length
      ? Math.round((att.filter((a) => a.present).length / att.length) * 100)
      : null,
    averagePercent: pcts.length ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null,
    certificate: cert && !cert.revoked ? "issued" : req ? "pending" : "none",
  };
}
export async function completionFor(userId: string, courseId: string) {
  const { student, courses } = await myCourses(userId);
  const c = courses.find((x) => x.courseId === courseId);
  if (!c) return fail(404, "You're not enrolled in that course.");
  return {
    courseId,
    title: c.title,
    ...completionSummary(await facts(student.id, userId, courseId)),
  };
}
export async function completionAll(userId: string) {
  const { student, courses } = await myCourses(userId);
  const out = [];
  for (const c of courses)
    out.push({
      courseId: c.courseId,
      title: c.title,
      ...completionSummary(await facts(student.id, userId, c.courseId)),
    });
  return { courses: out, complete: out.filter((c) => c.complete).length };
}
