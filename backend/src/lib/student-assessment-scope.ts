// A10 (STU013 + Assessment Centre list) — one rule for "which assessments does this student see", and the exam calendar.
// /exams/available/mine and /timetable/mine walked every enrolment (withdrawn ones too) and every course of the unit, so a
// student was shown assessments and sessions for courses they had left, or that were still drafts, archived or templates.
// Both now go through the same course scope the "My courses" picker uses (student-course-scope.ts).
import { quizClosesAt, quizOpensAt } from "./quiz-engine.js";

export type CalendarAssessment = {
  id: string;
  title: string;
  type: string;
  courseId: string;
  courseTitle: string;
  unitTitle: string;
  scheduledAt: Date | null;
  durationMinutes: number | null;
  opensAt?: Date | null;
  closesAt?: Date | null;
  isDraft?: boolean;
  totalMarks?: number;
};

/** One row per assessment, whichever route reached it (a unit retaken twice yields the same course twice). */
export function dedupeById<T extends { id: string }>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
}

/** Assessments that belong to the given courses and are published. Order is stable: soonest first, undated last. */
export function assessmentsForCourses<T extends CalendarAssessment>(
  rows: T[],
  courseIds: Iterable<string>,
): T[] {
  const allowed = new Set(courseIds);
  return dedupeById(rows.filter((a) => !a.isDraft && allowed.has(a.courseId))).sort(
    (a, b) =>
      (quizOpensAt(a)?.getTime() ?? Infinity) - (quizOpensAt(b)?.getTime() ?? Infinity) ||
      a.title.localeCompare(b.title),
  );
}

export type CalendarStatus = "upcoming" | "open" | "closed" | "done";
export type CalendarEntry = {
  assessmentId: string;
  title: string;
  type: string;
  courseTitle: string;
  unitTitle: string;
  startsAt: Date | null;
  endsAt: Date | null;
  durationMinutes: number | null;
  totalMarks: number | null;
  status: CalendarStatus;
  daysUntil: number | null;
};

/**
 * The student's examination calendar. `attempted` holds the assessment ids they already have a submission for.
 * An assessment with no date at all is left out: it has nothing to put on a calendar (it still appears in the list).
 * Past entries stay (marked closed/done) for `pastDays`, so a student can still find what they sat last week.
 */
export function buildExamCalendar(
  rows: CalendarAssessment[],
  attempted: Set<string>,
  now: Date,
  opts: { pastDays?: number } = {},
): CalendarEntry[] {
  const pastMs = (opts.pastDays ?? 30) * 86_400_000;
  const out: CalendarEntry[] = [];
  for (const a of rows) {
    const startsAt = quizOpensAt(a);
    const endsAt = quizClosesAt(a);
    if (!startsAt && !endsAt) continue;
    const last = endsAt ?? startsAt!;
    if (now.getTime() - last.getTime() > pastMs) continue;
    const done = attempted.has(a.id);
    const status: CalendarStatus =
      startsAt && now < startsAt
        ? "upcoming"
        : endsAt && now > endsAt
          ? done
            ? "done"
            : "closed"
          : done
            ? "done"
            : "open";
    const daysUntil =
      startsAt && now < startsAt
        ? Math.ceil((startsAt.getTime() - now.getTime()) / 86_400_000)
        : null;
    out.push({
      assessmentId: a.id,
      title: a.title,
      type: a.type,
      courseTitle: a.courseTitle,
      unitTitle: a.unitTitle,
      startsAt,
      endsAt,
      durationMinutes: a.durationMinutes,
      totalMarks: a.totalMarks ?? null,
      status,
      daysUntil,
    });
  }
  const key = (e: CalendarEntry) => (e.startsAt ?? e.endsAt)!.getTime();
  const upcoming = out
    .filter((e) => e.status === "upcoming" || e.status === "open")
    .sort((x, y) => key(x) - key(y));
  const past = out
    .filter((e) => e.status === "closed" || e.status === "done")
    .sort((x, y) => key(y) - key(x));
  return [...upcoming, ...past];
}

/** Timetable rows only for courses the student can actually open. */
export function timetableForCourses<T extends { courseId: string; id: string }>(
  entries: T[],
  courseIds: Iterable<string>,
): T[] {
  const allowed = new Set(courseIds);
  return dedupeById(entries.filter((e) => allowed.has(e.courseId)));
}
