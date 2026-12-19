// A9 (STU001/002/003/008) — one rule for "which courses does this student see".
// The course picker (/me/courses) already hid draft, archived and template courses and honoured course-level
// enrolments; the dashboard, progress overview and deadline list each re-derived the set from the unit alone, so a
// student could be shown (and graded on) a course they could not open. Everything now goes through this service.
import { studentCourseList, type CourseListSource } from "./enrolment-eligibility.js";

export type ScopedCourse = ReturnType<typeof studentCourseList>[number];

/** Live = still being studied. Finished (completed/failed) courses stay revisitable but are not "current work". */
export const LIVE_STATUS = "in_progress";

export function courseScope(
  enrolments: CourseListSource[],
  opts: { liveOnly?: boolean } = {},
): ScopedCourse[] {
  const all = studentCourseList(enrolments);
  return opts.liveOnly ? all.filter((c) => c.status === LIVE_STATUS) : all;
}

export function scopedCourseIds(
  enrolments: CourseListSource[],
  opts: { liveOnly?: boolean } = {},
): string[] {
  return courseScope(enrolments, opts).map((c) => c.courseId);
}

/** Per-course lesson progress from already-loaded rows. Completions of lessons that are no longer published do not count. */
export function lessonProgressFor(
  courses: { courseId: string; title: string }[],
  publishedLessons: { id: string; courseId: string }[],
  completedLessonIds: Iterable<string>,
) {
  const done = new Set(completedLessonIds);
  return courses.map((c) => {
    const mine = publishedLessons.filter((l) => l.courseId === c.courseId);
    const n = mine.filter((l) => done.has(l.id)).length;
    return {
      courseId: c.courseId,
      title: c.title,
      lessonsDone: n,
      lessonsTotal: mine.length,
      percent: mine.length > 0 ? Math.min(100, Math.round((n / mine.length) * 100)) : 0,
    };
  });
}

/**
 * Unit-level progress: completed units over the programme's units. A programme with no units reads 0, and a
 * completed unit that is not part of the programme cannot push the figure past 100.
 */
export function programmeProgress(programmeUnitIds: string[], completedUnitIds: string[]) {
  const wanted = new Set(programmeUnitIds);
  const done = new Set(completedUnitIds.filter((id) => wanted.has(id)));
  return {
    completed: done.size,
    total: wanted.size,
    percent: wanted.size > 0 ? Math.round((done.size / wanted.size) * 100) : 0,
  };
}
