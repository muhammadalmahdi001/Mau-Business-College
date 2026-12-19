// A34 STU006 — resume learning: the next lesson to open in a course (or the course the learner touched most recently), the last lesson done, how much was skipped and the percentage complete.
import { prisma } from "./prisma.js";
import { pickResumeCourse, resumePoint, type LessonRef } from "./a34-stu-rules.js";
import { fail, myCourses } from "./a34-kit.js";

async function pointFor(studentId: string, courseId: string) {
  const lessons = await prisma.lesson.findMany({
    where: { module: { courseId }, isPublished: true },
    select: { id: true, title: true, order: true, module: { select: { order: true } } },
    take: 2000,
  });
  const refs: LessonRef[] = lessons.map((l) => ({
    id: l.id,
    title: l.title,
    courseId,
    moduleOrder: l.module?.order ?? 0,
    order: l.order,
  }));
  const done = await prisma.lessonProgress.findMany({
    where: { studentId, lessonId: { in: refs.map((r) => r.id) } },
    select: { lessonId: true, completedAt: true },
  });
  return resumePoint(refs, done);
}
export async function resumeCourse(userId: string, courseId: string) {
  const { student, courses } = await myCourses(userId);
  const c = courses.find((x) => x.courseId === courseId);
  if (!c) return fail(404, "You're not enrolled in that course.");
  return { courseId, title: c.title, ...(await pointFor(student.id, courseId)) };
}
/** "Continue where you left off" across all courses: the unfinished course touched most recently. */
export async function resumeAnywhere(userId: string) {
  const { student, courses } = await myCourses(userId);
  const pts = [];
  for (const c of courses) {
    const p = await pointFor(student.id, c.courseId);
    pts.push({
      courseId: c.courseId,
      title: c.title,
      lastAt: p.last?.completedAt ?? null,
      finished: p.finished || p.total === 0,
      point: p,
    });
  }
  const pick = pickResumeCourse(pts);
  if (!pick)
    return {
      courseId: null,
      message: pts.length
        ? "You've finished every lesson in your courses."
        : "You're not enrolled in any course yet.",
    };
  const p = pts.find((x) => x.courseId === pick.courseId)!;
  return { courseId: p.courseId, title: p.title, ...p.point };
}
