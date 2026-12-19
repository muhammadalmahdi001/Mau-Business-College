// A6b (CNT026/CNT027) — database side of lesson sequencing. Rules live in lesson-sequence.ts.
import { prisma } from "./prisma.js";
import { orderedLessonIds } from "./lesson-sequence.js";

export type SequenceContext = { sequential: boolean; flat: string[]; completed: Set<string> };

/** The course's published lesson order, whether it is sequential, and what this student has finished. */
export async function loadSequenceContext(
  courseId: string,
  studentId: string,
): Promise<SequenceContext | null> {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: {
      sequentialLessons: true,
      modules: {
        select: {
          id: true,
          order: true,
          lessons: { where: { isPublished: true }, select: { id: true, order: true } },
        },
      },
    },
  });
  if (!course) return null;
  const flat = orderedLessonIds(course.modules);
  const done = flat.length
    ? await prisma.lessonProgress.findMany({
        where: { studentId, lessonId: { in: flat } },
        select: { lessonId: true },
      })
    : [];
  return {
    sequential: course.sequentialLessons,
    flat,
    completed: new Set(done.map((d) => d.lessonId)),
  };
}
