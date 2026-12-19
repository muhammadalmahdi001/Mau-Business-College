// A6b (CRS038) — database side of course progress reporting. Arithmetic lives in course-progress.ts.
import { prisma } from "./prisma.js";

/** Lessons learners can currently see: published ones in this course. */
export async function publishedLessons(
  courseId: string,
): Promise<{ id: string; title: string; moduleId: string }[]> {
  return prisma.lesson.findMany({
    where: { module: { courseId }, isPublished: true },
    select: { id: true, title: true, moduleId: true },
  });
}

/** studentId → number of PUBLISHED lessons completed (completions of since-unpublished lessons are not counted). */
export async function completedPublishedByStudent(
  courseId: string,
  studentIds: string[],
): Promise<Map<string, number>> {
  if (!studentIds.length) return new Map();
  const rows = await prisma.lessonProgress.groupBy({
    by: ["studentId"],
    where: { studentId: { in: studentIds }, lesson: { module: { courseId }, isPublished: true } },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.studentId, r._count._all]));
}
