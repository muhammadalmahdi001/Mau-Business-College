// A6b (CRS041) — database side of course evaluation. Rules live in course-evaluation.ts.
import { prisma } from "./prisma.js";
import { loadStudentCourseScope } from "./student-course-scope-db.js";
import { DEFAULT_SETTING, type EvaluationSetting } from "./course-evaluation.js";

export async function getEvaluationSetting(courseId: string): Promise<EvaluationSetting> {
  const row = await prisma.courseEvaluationSetting.findUnique({ where: { courseId } });
  return row
    ? {
        enabled: row.enabled,
        opensAt: row.opensAt,
        closesAt: row.closesAt,
        askTrainerRating: row.askTrainerRating,
        allowComments: row.allowComments,
        minResponses: row.minResponses,
      }
    : { ...DEFAULT_SETTING };
}

/**
 * The student record for this account, if they can currently open this course. A10: this used to accept any course of a
 * unit the student was enrolled in, so a draft, archived or template course (or one from a past intake) could be rated.
 * It now uses the same course scope as the "My courses" list.
 */
export async function enrolledStudentFor(
  userId: string,
  courseId: string,
): Promise<{ studentId: string; course: { id: string; trainerId: string | null } } | null> {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { id: true, trainerId: true },
  });
  if (!course) return null;
  const student = await prisma.student.findUnique({ where: { userId }, select: { id: true } });
  if (!student) return null;
  const scope = await loadStudentCourseScope(student.id);
  return scope.some((c) => c.courseId === courseId)
    ? { studentId: student.id, course: { id: course.id, trainerId: course.trainerId } }
    : null;
}
