// A6b (CRS008, CRS010) — rules for mapping a course onto a unit (and so onto a programme) and for editing its description.
//
// Gaps these close:
//  * PATCH /courses/:id accepted any unitId. Enrolments, assessments, assignments and attendance hang off the course's
//    unit/course, so moving a live course to another unit silently stranded students and orphaned their records;
//  * POST /courses with an unknown unit or trainer surfaced a raw Prisma foreign-key message;
//  * a course could be created under a programme whose approval had been withdrawn;
//  * an admin could never clear a course description (the form sent `undefined` for an empty box).
// Pure functions, no database imports, so they are unit-testable.

export type UnitFacts = {
  id: string;
  code: string;
  programme: { id: string; name: string; approvalStatus: string };
} | null;

/** Why this course cannot be mapped to the given unit, or null when it can. */
export function mappingProblem(unit: UnitFacts, trainerFound: boolean | null): string | null {
  if (!unit) return "That unit does not exist.";
  if (unit.programme.approvalStatus === "withdrawn")
    return `Programme "${unit.programme.name}" has been withdrawn, so courses cannot be created or moved under it.`;
  if (trainerFound === false) return "That trainer profile does not exist.";
  return null;
}

export type CourseDependents = {
  activeEnrolments: number;
  assessments: number;
  assignments: number;
  attendanceRecords: number;
  timetableEntries: number;
  liveClasses: number;
  modules: number;
};

const LABELS: [keyof CourseDependents, string][] = [
  ["activeEnrolments", "active enrolment"],
  ["assessments", "assessment"],
  ["assignments", "assignment"],
  ["attendanceRecords", "attendance record"],
  ["timetableEntries", "timetable entr"],
  ["liveClasses", "live class"],
  ["modules", "content module"],
];

function label(key: string, n: number): string {
  if (key === "timetable entr") return `${n} timetable ${n === 1 ? "entry" : "entries"}`;
  if (key === "live class") return `${n} live class${n === 1 ? "" : "es"}`;
  return `${n} ${key}${n === 1 ? "" : "s"}`;
}

/** Moving a course to a different unit is only safe while nothing depends on its current unit. */
export function unitChangeProblem(
  currentUnitId: string,
  newUnitId: string | undefined,
  d: CourseDependents,
): string | null {
  if (newUnitId === undefined || newUnitId === currentUnitId) return null;
  const used = LABELS.filter(([k]) => d[k] > 0).map(([k, l]) => label(l, d[k]));
  if (!used.length) return null;
  return `This course cannot be moved to another unit because it already has ${used.join(", ")}. Create a new course for the other unit instead.`;
}

/** Trimmed description; empty or whitespace clears it (null); undefined leaves it untouched. */
export function normaliseDescription(input: string | null | undefined): string | null | undefined {
  if (input === undefined) return undefined;
  if (input === null) return null;
  const t = input.trim();
  return t === "" ? null : t;
}

export type MappedCourse = {
  unit: {
    id: string;
    code: string;
    title: string;
    semester: number;
    programme: { id: string; name: string; slug?: string };
  };
};

/** The programme → unit → course mapping as the screens show it. */
export function describeMapping(c: MappedCourse) {
  return {
    programmeId: c.unit.programme.id,
    programmeName: c.unit.programme.name,
    unitId: c.unit.id,
    unitCode: c.unit.code,
    unitTitle: c.unit.title,
    semester: c.unit.semester,
  };
}

/** Prisma `where` for the optional ?programmeId= / ?unitId= filters on the course list. */
export function mappingFilter(q: {
  programmeId?: unknown;
  unitId?: unknown;
}): Record<string, unknown> {
  const where: Record<string, unknown> = {};
  if (typeof q.unitId === "string" && q.unitId) where.unitId = q.unitId;
  if (typeof q.programmeId === "string" && q.programmeId)
    where.unit = { programmeId: q.programmeId };
  return where;
}
