// A5 — course lifecycle rules (CRS003/004/011/012/013/014/019/020/021/025/030/040/043).
// Pure functions, no database imports, so every rule is unit-testable and shared by
// the student registration path, the registrar path and the admin course routes.

export const DELIVERY_MODES = ["in_person", "online", "blended"] as const;
export type DeliveryMode = (typeof DELIVERY_MODES)[number];

/** Languages offered in course settings. Free codes are allowed (ISO 639-1, 2 letters) so a new language needs no deploy. */
export const LANGUAGE_CODE = /^[a-z]{2}(-[A-Z]{2})?$/;

export type CourseSchedule = {
  enrolmentOpensAt?: Date | null;
  enrolmentClosesAt?: Date | null;
  startDate?: Date | null;
  endDate?: Date | null;
};

/** Returns human-readable problems with a course's dates; empty array means the schedule is coherent. */
export function validateCourseSchedule(s: CourseSchedule): string[] {
  const problems: string[] = [];
  const { enrolmentOpensAt: open, enrolmentClosesAt: close, startDate: start, endDate: end } = s;
  if (open && close && close <= open) problems.push("Enrolment must close after it opens.");
  if (start && end && end < start)
    problems.push("The course end date cannot be before its start date.");
  if (close && end && close > end)
    problems.push("Enrolment cannot stay open after the course has ended.");
  if (open && end && open > end) problems.push("Enrolment cannot open after the course has ended.");
  return problems;
}

export type RegistrationFacts = {
  archivedAt?: Date | null;
  isTemplate?: boolean;
  publishedAt?: Date | null;
  capacity?: number | null;
  enrolmentOpensAt?: Date | null;
  enrolmentClosesAt?: Date | null;
  endDate?: Date | null;
};
export type RegistrationBlock = {
  code: "ARCHIVED" | "TEMPLATE" | "NOT_PUBLISHED" | "NOT_OPEN" | "CLOSED" | "FULL" | "ENDED";
  message: string;
};

/** Why a student cannot register for this course right now, or null if they can. `activeCount` = enrolments not withdrawn. */
export function registrationBlock(
  c: RegistrationFacts,
  now: Date,
  activeCount: number,
): RegistrationBlock | null {
  if (c.archivedAt)
    return {
      code: "ARCHIVED",
      message: "This course is archived and no longer accepts registrations.",
    };
  if (c.isTemplate)
    return {
      code: "TEMPLATE",
      message: "This is a course template, not a course students can register for.",
    };
  if (!c.publishedAt)
    return { code: "NOT_PUBLISHED", message: "This course has not been published yet." };
  if (c.enrolmentOpensAt && c.enrolmentOpensAt > now) {
    return {
      code: "NOT_OPEN",
      message: `Enrolment for this course opens on ${c.enrolmentOpensAt.toISOString().slice(0, 10)}.`,
    };
  }
  if (c.enrolmentClosesAt && c.enrolmentClosesAt < now) {
    return {
      code: "CLOSED",
      message: `Enrolment for this course closed on ${c.enrolmentClosesAt.toISOString().slice(0, 10)}.`,
    };
  }
  if (c.endDate && c.endDate < now)
    return { code: "ENDED", message: "This course has already ended." };
  if (c.capacity != null && activeCount >= c.capacity)
    return { code: "FULL", message: "This course is full." };
  return null;
}

export function seatsRemaining(
  capacity: number | null | undefined,
  activeCount: number,
): number | null {
  return capacity == null ? null : Math.max(0, capacity - activeCount);
}

/** Catalogue prerequisites (course ids) the student has not completed. */
export function missingPrerequisiteCourses(
  prerequisiteCourseIds: string[],
  completedCourseIds: Iterable<string>,
): string[] {
  const done = new Set(completedCourseIds);
  return prerequisiteCourseIds.filter((id) => !done.has(id));
}

/** Co-requisites must be registered in the same request or already held this term. */
export function missingCorequisites(
  corequisiteCourseIds: string[],
  selectedCourseIds: Iterable<string>,
  heldThisTermCourseIds: Iterable<string>,
): string[] {
  const have = new Set([...selectedCourseIds, ...heldThisTermCourseIds]);
  return corequisiteCourseIds.filter((id) => !have.has(id));
}

/** A set of "must come before" edges has a cycle if any course can reach itself. Used to reject circular prerequisites. */
export function wouldCreateCycle(
  courseId: string,
  newPrereqIds: string[],
  prereqsOf: (id: string) => string[],
): boolean {
  const seen = new Set<string>();
  const stack = [...newPrereqIds];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === courseId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...prereqsOf(id));
  }
  return false;
}

/** Courses whose end date is older than `months` and that have no active learners — candidates for retirement (archive). */
export function retirementDue(
  c: { archivedAt?: Date | null; endDate?: Date | null; isTemplate?: boolean },
  activeCount: number,
  now: Date,
  months: number,
): boolean {
  if (c.archivedAt || c.isTemplate || !c.endDate || activeCount > 0) return false;
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - months);
  return c.endDate < cutoff;
}

export const TRACKED_COURSE_FIELDS = [
  "title",
  "description",
  "unitId",
  "trainerId",
  "managerUserId",
  "category",
  "tags",
  "deliveryMode",
  "workloadHours",
  "capacity",
  "enrolmentOpensAt",
  "enrolmentClosesAt",
  "startDate",
  "endDate",
  "language",
  "policies",
  "corequisiteCourseIds",
  "isTemplate",
  "publishedAt",
  "lmsEngine",
] as const;

const norm = (v: unknown): unknown =>
  v instanceof Date ? v.toISOString() : Array.isArray(v) ? [...v].sort() : (v ?? null);

/** { field: { from, to } } for every tracked field whose value actually changed. */
export function diffCourse(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): Record<string, { from: unknown; to: unknown }> {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const f of TRACKED_COURSE_FIELDS) {
    if (!(f in after)) continue;
    const a = norm(before[f]);
    const b = norm(after[f]);
    if (JSON.stringify(a) !== JSON.stringify(b)) out[f] = { from: a, to: b };
  }
  return out;
}

/** Fields a revision restore may put back: settings only, never ownership, publication or archive state. */
export const RESTORABLE_FIELDS = [
  "title",
  "description",
  "category",
  "tags",
  "deliveryMode",
  "workloadHours",
  "capacity",
  "enrolmentOpensAt",
  "enrolmentClosesAt",
  "startDate",
  "endDate",
  "language",
  "policies",
] as const;

/** Builds the update that undoes a revision's changes, limited to restorable fields. */
export function revertPatch(
  changes: Record<string, { from: unknown; to: unknown }>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of RESTORABLE_FIELDS) {
    if (!(f in changes)) continue;
    const from = changes[f].from;
    out[f] =
      ["enrolmentOpensAt", "enrolmentClosesAt", "startDate", "endDate"].includes(f) &&
      typeof from === "string"
        ? new Date(from)
        : from;
  }
  return out;
}
