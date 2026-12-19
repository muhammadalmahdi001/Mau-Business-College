// A9 (TRN001) — the trainer dashboard's teaching load. Two figures were wrong:
//  * students per course was the head-count of every enrolment on the *unit*, so a course-specific enrolment for
//    another course of the same unit was counted, and course-level enrolments were not;
//  * "ungraded" counted work from withdrawn students and unfinished drafts, and quiz attempts still in progress.
// Pure functions, no database imports.

export type SubmissionFact = {
  score: number | null;
  isDraft?: boolean | null;
  studentUserId: string;
};

/** Work that is actually waiting for this trainer: handed in, unmarked, from a student still on the course. */
export function ungradedCount(
  subs: SubmissionFact[],
  liveStudentUserIds: ReadonlySet<string>,
): number {
  return subs.filter(
    (s) => s.score === null && !s.isDraft && liveStudentUserIds.has(s.studentUserId),
  ).length;
}

export function teachingLoad(
  rows: { courseId: string; title: string; studentCount: number; ungradedSubmissions: number }[],
) {
  return {
    courses: rows,
    totalUngraded: rows.reduce((s, c) => s + c.ungradedSubmissions, 0),
    // A student on two of the trainer's courses is one person, so callers pass distinct ids for this figure.
  };
}

export function distinctCount(ids: Iterable<string>): number {
  return new Set(ids).size;
}
