// A9 — database side of student-course-scope.ts.
import { prisma } from "./prisma.js";
import { courseScope, type ScopedCourse } from "./student-course-scope.js";

/** The student's courses, resolved exactly as the "My courses" picker does. */
export async function loadStudentCourseScope(
  studentId: string,
  opts: { liveOnly?: boolean } = {},
): Promise<ScopedCourse[]> {
  const enrolments = await prisma.enrollment.findMany({
    where: { studentId, status: { not: "withdrawn" } },
    include: {
      unit: { include: { courses: { include: { trainer: true } } } },
      course: { include: { trainer: true } },
    },
  });
  return courseScope(enrolments as never, opts);
}
