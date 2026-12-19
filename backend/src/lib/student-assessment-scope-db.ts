// A10 — database side of student-assessment-scope.ts.
import { prisma } from "./prisma.js";
import { loadStudentCourseScope } from "./student-course-scope-db.js";
import { assessmentsForCourses, type CalendarAssessment } from "./student-assessment-scope.js";

/** Published assessments of the courses this student can open (course picker rules), with course/unit titles attached. */
export async function loadStudentAssessments(studentId: string) {
  const scope = await loadStudentCourseScope(studentId);
  if (scope.length === 0) return { scope, assessments: [] as never[] };
  const titles = new Map(scope.map((c) => [c.courseId, c]));
  const rows = await prisma.assessment.findMany({
    where: { courseId: { in: scope.map((c) => c.courseId) }, isDraft: false },
  });
  const withTitles = rows.map((a) => ({
    ...a,
    courseTitle: titles.get(a.courseId)!.title,
    unitTitle: titles.get(a.courseId)!.unitTitle,
  }));
  return {
    scope,
    assessments: assessmentsForCourses(
      withTitles,
      scope.map((c) => c.courseId),
    ),
  };
}
