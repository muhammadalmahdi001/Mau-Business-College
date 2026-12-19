// A6b (ENR) — pure rules for putting a student into a unit/course, withdrawing them, and listing a roster.
//
// Gaps these close:
//  * the registrar path accepted any studentId/unitId (raw FK errors), ignored programme, academic status and courseId,
//    and refused to re-enrol a student whose earlier same-term enrolment was withdrawn;
//  * the student self-service path ignored withdrawn rows in its duplicate check, so re-registering after a withdrawal
//    hit the [studentId, unitId, semester] unique key and surfaced a raw Prisma error;
//  * withdraw accepted completed/failed enrolments, wiping a graded outcome;
//  * the trainer roster listed withdrawn students and every other course's students on the same unit, with no export.
// No database imports, so this is unit-testable.

export type EnrolmentStatus = "in_progress" | "completed" | "failed" | "withdrawn";

export type ExistingEnrolment = {
  id: string;
  unitId: string;
  courseId: string | null;
  semester: string;
  status: string;
};

/** Academic statuses that may not be put into new coursework. */
const BLOCKED_STATUS: Record<string, string> = {
  SUSPENDED: "is suspended",
  WITHDRAWN: "has withdrawn from the programme",
  GRADUATED: "has already graduated",
  EXCLUDED: "has been excluded",
  ON_LEAVE: "is on leave",
};

export function academicStatusProblem(status: string | null | undefined): string | null {
  const why = BLOCKED_STATUS[(status ?? "ACTIVE").toUpperCase()];
  return why ? `This student ${why} and cannot be enrolled.` : null;
}

export type EnrolPlan =
  | { action: "create" }
  | { action: "reactivate"; enrolmentId: string }
  | { action: "refuse"; message: string; code: "ALREADY_ENROLLED" | "ALREADY_COMPLETED" };

/**
 * Decides what to do for (student, unit, semester) given the student's existing rows for that unit.
 * A withdrawn row for the same semester is reactivated (the unique key forbids a second one); a live row refuses;
 * a completed row for another term refuses (no retake without a deliberate failed/withdrawn history).
 */
export function planEnrolment(existingForUnit: ExistingEnrolment[], semester: string): EnrolPlan {
  const same = existingForUnit.find((e) => e.semester === semester);
  if (same) {
    if (same.status === "withdrawn") return { action: "reactivate", enrolmentId: same.id };
    return {
      action: "refuse",
      code: "ALREADY_ENROLLED",
      message: "Student is already enrolled in that unit for that semester.",
    };
  }
  if (existingForUnit.some((e) => e.status === "completed")) {
    return {
      action: "refuse",
      code: "ALREADY_COMPLETED",
      message: "Student has already completed that unit.",
    };
  }
  const live = existingForUnit.find((e) => e.status === "in_progress");
  if (live)
    return {
      action: "refuse",
      code: "ALREADY_ENROLLED",
      message: `Student is already taking that unit in ${live.semester}.`,
    };
  return { action: "create" };
}

/** Only a live enrolment can be withdrawn; completed/failed rows are academic record. */
export function withdrawProblem(status: string): string | null {
  if (status === "withdrawn") return "Already withdrawn.";
  if (status === "completed" || status === "failed")
    return `A ${status} enrolment is part of the academic record and cannot be withdrawn.`;
  return null;
}

// ----- bulk enrolment -------------------------------------------------------

export type BulkRow = { studentNumber: string; line: number };

/** Parses pasted student numbers (one per line, comma, semicolon or space separated); drops blanks and exact duplicates. */
export function parseStudentNumbers(
  text: string,
  max = 500,
): { rows: BulkRow[]; duplicates: string[]; tooMany: boolean } {
  const seen = new Set<string>();
  const duplicates: string[] = [];
  const rows: BulkRow[] = [];
  text.split(/\r?\n/).forEach((lineText, i) => {
    for (const raw of lineText.split(/[,;\s]+/)) {
      const n = raw.trim();
      if (!n) continue;
      const key = n.toLowerCase();
      if (seen.has(key)) {
        duplicates.push(n);
        continue;
      }
      seen.add(key);
      rows.push({ studentNumber: n, line: i + 1 });
    }
  });
  return { rows: rows.slice(0, max), duplicates, tooMany: rows.length > max };
}

export type BulkOutcome = {
  studentNumber: string;
  result: "enrolled" | "reactivated" | "skipped";
  reason?: string;
};

export function summariseBulk(outcomes: BulkOutcome[]) {
  const count = (r: BulkOutcome["result"]) => outcomes.filter((o) => o.result === r).length;
  return {
    total: outcomes.length,
    enrolled: count("enrolled"),
    reactivated: count("reactivated"),
    skipped: count("skipped"),
  };
}

// ----- roster ---------------------------------------------------------------

export type RosterSource = {
  studentId: string;
  userId?: string;
  fullName: string;
  studentNumber: string;
  status: string;
  semester: string;
  courseId: string | null;
  createdAt: Date | string;
};

/** Live roster for a course: only this course's rows (or legacy unit-level rows with no course), withdrawn hidden unless asked, one row per student. */
export function buildRoster<T extends RosterSource>(
  rows: T[],
  courseId: string,
  opts: { includeWithdrawn?: boolean } = {},
): T[] {
  const byStudent = new Map<string, T>();
  for (const r of rows) {
    if (r.courseId !== null && r.courseId !== courseId) continue;
    if (!opts.includeWithdrawn && r.status === "withdrawn") continue;
    const prior = byStudent.get(r.studentId);
    if (!prior || new Date(r.createdAt) > new Date(prior.createdAt)) byStudent.set(r.studentId, r);
  }
  return [...byStudent.values()].sort(
    (a, b) =>
      a.fullName.localeCompare(b.fullName) || a.studentNumber.localeCompare(b.studentNumber),
  );
}

export const ROSTER_CSV_HEADER = ["Student number", "Name", "Semester", "Status"];

export function rosterCsvRows(roster: RosterSource[]): string[][] {
  return [
    ROSTER_CSV_HEADER,
    ...roster.map((r) => [r.studentNumber, r.fullName, r.semester, r.status]),
  ];
}

export function rosterFileName(courseTitle: string, today = new Date()): string {
  const slug =
    courseTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "course";
  return `roster-${slug}-${today.toISOString().slice(0, 10)}.csv`;
}

// ----- student course list (ENR021) ----------------------------------------

export type CourseListSource = {
  status: string;
  semester: string;
  unit: { title: string; courses: CourseLite[] };
  course: CourseLite | null;
};
type CourseLite = {
  id: string;
  title: string;
  lmsEngine: string;
  archivedAt: Date | null;
  isTemplate: boolean;
  publishedAt: Date | null;
  trainer: { fullName: string } | null;
};

/**
 * What the student's course picker shows: live enrolments first, then completed/failed ones (still revisitable),
 * never withdrawn. A unit-level (legacy) enrolment expands to that unit's published, non-archived, non-template courses.
 * One entry per course, taking the most relevant enrolment.
 */
export function studentCourseList(enrolments: CourseListSource[]) {
  const rank = (s: string) => (s === "in_progress" ? 0 : 1);
  const out = new Map<
    string,
    {
      courseId: string;
      title: string;
      unitTitle: string;
      trainerName: string;
      lmsEngine: string;
      status: string;
      semester: string;
    }
  >();
  for (const e of [...enrolments]
    .filter((x) => x.status !== "withdrawn")
    .sort((a, b) => rank(a.status) - rank(b.status))) {
    const courses = e.course ? [e.course] : e.unit.courses.filter((c) => c.publishedAt);
    for (const c of courses) {
      if (c.archivedAt || c.isTemplate || out.has(c.id)) continue;
      out.set(c.id, {
        courseId: c.id,
        title: c.title,
        unitTitle: e.unit.title,
        trainerName: c.trainer?.fullName ?? "Unassigned",
        lmsEngine: c.lmsEngine,
        status: e.status,
        semester: e.semester,
      });
    }
  }
  return [...out.values()];
}
