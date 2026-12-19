// A15 (PRV024) — pure rule: which enrolment rows belong to a course.
/** An enrolment counts for a course when it points at that course, or is a legacy unit-level row (no course set). */
export const enrolmentInCourse = (
  e: { courseId: string | null; status?: string },
  courseId: string,
): boolean => (e.courseId === courseId || e.courseId === null) && e.status !== "withdrawn";
