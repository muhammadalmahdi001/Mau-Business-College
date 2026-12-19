// Who may see or change a course. The trainer portal's routes used to trust
// any authenticated caller (a student could read a course roster or post an
// "announcement" to a whole class). Every course-scoped trainer route now
// goes through these checks instead.

import { prisma } from "./prisma.js";
import { decideCourseAccess } from "./enrolment-access-policy-service.js"; // A32 ENR018/027/029
import { hasActiveAuditAccess } from "./enrolment-audit-access-service.js"; // A32 ENR017
import { enrollmentGrantsAccess } from "./enrolment-rules.js";
import { hasActiveCover } from "./trainer-cover-lookup.js"; // A34 TRN046
export { enrollmentGrantsAccess };

export type Actor = { id: string; role: string };

/** Staff who oversee teaching without owning the course (read-only oversight). */
export const COURSE_OVERSIGHT_ROLES = [
  "SUPER_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "QA_OFFICER",
  "EXAMINATION_OFFICER",
  "REGISTRAR",
  "ICT_ADMIN",
  "AUDITOR",
  "REGULATORY_INSPECTOR",
  // A18 (IAM008): EXTERNAL_EXAMINER is not listed. An examiner used to read every course's roster, results and analytics.
  // They now reach only the assessments they are appointed to, through lib/examiner-service.ts.
];

const LEARNER_ROLES = ["STUDENT", "APPLICANT", "ALUMNUS", "EMPLOYER"];

export function isLearnerRole(role: string): boolean {
  return LEARNER_ROLES.includes(role);
}

export async function trainerIdForUser(userId: string): Promise<string | null> {
  const trainer = await prisma.trainer.findUnique({ where: { userId }, select: { id: true } });
  return trainer?.id ?? null;
}

/** Prisma filter for "courses this trainer teaches": lead trainer, or added as co-trainer/assistant. Same rule as canTeachCourse. */
export function teachingCourseFilter(trainerId: string) {
  return {
    OR: [
      { trainerId },
      { coTrainers: { some: { trainerId, role: { in: ["CO_TRAINER", "ASSISTANT"] } } } },
    ],
  };
}

/** The course's own trainer (or SUPER_ADMIN) — may edit content, grade, mark attendance, run live classes. */
export async function canTeachCourse(actor: Actor, courseId: string): Promise<boolean> {
  if (actor.role === "SUPER_ADMIN") return true;
  if (actor.role !== "TRAINER") return false;
  const trainerId = await trainerIdForUser(actor.id);
  if (!trainerId) return false;
  // A5 (CRS016): the lead trainer, or a co-trainer / assistant added to the course. Guests are read-only (see canViewCourseAsStaff).
  const course = await prisma.course.findFirst({
    where: {
      id: courseId,
      OR: [
        { trainerId },
        { coTrainers: { some: { trainerId, role: { in: ["CO_TRAINER", "ASSISTANT"] } } } },
      ],
    },
    select: { id: true },
  });
  return !!course || (await hasActiveCover(actor.id, courseId)); // A34 TRN046: a substitute with an active handover teaches the course for its period
}

/** Teaching trainer, or an oversight role: may read rosters, analytics, at-risk lists. */
export async function canViewCourseAsStaff(actor: Actor, courseId: string): Promise<boolean> {
  if (actor.role === "EXTERNAL_EXAMINER") return false; // appointment-scoped access only — see examiner-service.ts
  if (COURSE_OVERSIGHT_ROLES.includes(actor.role)) return true;
  if (await canTeachCourse(actor, courseId)) return true;
  // A5 (CRS016/CRS018): the course manager and guest co-trainers may read the roster and results but not change them.
  if (isLearnerRole(actor.role)) return false;
  const trainerId = await trainerIdForUser(actor.id);
  const row = await prisma.course.findFirst({
    where: {
      id: courseId,
      OR: [
        { managerUserId: actor.id },
        ...(trainerId ? [{ coTrainers: { some: { trainerId } } }] : []),
      ],
    },
    select: { id: true },
  });
  return !!row;
}

/** Enrolled in the course's unit and allowed in by the institution's access policy (A32: holds, dates and withdrawal are decided in enrolment-access-policy-service; a completed student can still revisit content by default). */
export async function isEnrolledInCourse(userId: string, courseId: string): Promise<boolean> {
  return (await decideCourseAccess(userId, courseId)).allowed;
}

export async function canAccessCourseContent(actor: Actor, courseId: string): Promise<boolean> {
  if (await hasActiveAuditAccess(actor.id, courseId)) return true; // A32 ENR017: time-limited audit access
  if (actor.role === "EXTERNAL_EXAMINER") return false; // the generic "any other staff role" fallback below must not admit them
  if (await canViewCourseAsStaff(actor, courseId)) return true;
  if (isLearnerRole(actor.role)) return isEnrolledInCourse(actor.id, courseId);
  // Any other staff role (e.g. librarian, counsellor) keeps the read access it had before.
  return !isLearnerRole(actor.role);
}

/** Route helper (KSEC-007): 404 unless the caller may see this course's content. Enrolled students, teaching/oversight staff. */
export async function courseGate(
  req: { user?: Actor },
  res: { status: (n: number) => { json: (b: unknown) => unknown } },
  courseId: string,
): Promise<boolean> {
  if (req.user && (await canAccessCourseContent(req.user, courseId))) return true;
  // A32 ENR028: a student whose access is restricted is told why instead of a bare "not found".
  if (req.user && isLearnerRole(req.user.role)) {
    const d = await decideCourseAccess(req.user.id, courseId, { log: false });
    if (!d.allowed && d.studentMessage) {
      res
        .status(403)
        .json({ message: d.studentMessage, code: "ACCESS_RESTRICTED", reason: d.reasonCode });
      return false;
    }
  }
  res.status(404).json({ message: "Course not found.", code: "NOT_FOUND" });
  return false;
}
