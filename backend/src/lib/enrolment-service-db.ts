// A6b (ENR) — registrar-side enrolment service: single, bulk, withdraw and roster. Rules live in enrolment-eligibility.ts.
import { prisma } from "./prisma.js";
import { emitPortalEvent } from "../integration/events.js";
import { syncMoodleEnrolment } from "./course-enrolment-sync.js";
import { activeEnrolmentCount } from "./course-ops.js";
import { registrationBlock } from "./course-lifecycle.js";
import { recordStatusEvent } from "./enrolment-status-history-service.js"; // A32 ENR013
import { afterWithdrawal } from "./enrolment-withdrawal-sync-service.js"; // A32 ENR007
import { notifyEnrolmentChange } from "./enrolment-change-notifier-service.js"; // A32 ENR020
import {
  academicStatusProblem,
  planEnrolment,
  withdrawProblem,
  buildRoster,
  parseStudentNumbers,
  summariseBulk,
  type BulkOutcome,
  type RosterSource,
} from "./enrolment-eligibility.js";

export class EnrolmentRefused extends Error {
  constructor(
    message: string,
    public status = 409,
    public code?: string,
    public extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export type EnrolInput = {
  studentId: string;
  unitId: string;
  courseId?: string | null;
  semester: string;
  actorId: string;
  overridePrerequisite?: boolean;
  source?: string;
};

/** Enrols (or reactivates) one student. Throws EnrolmentRefused with a user-facing message; never a raw Prisma error. */
export async function enrolStudentInUnit(input: EnrolInput) {
  const [student, unit] = await Promise.all([
    prisma.student.findUnique({
      where: { id: input.studentId },
      select: { id: true, programmeId: true, academicStatus: true, studentNumber: true },
    }),
    prisma.unit.findUnique({
      where: { id: input.unitId },
      select: {
        id: true,
        code: true,
        programmeId: true,
        prerequisiteUnitIds: true,
        vblEnabled: true,
        creditHours: true,
      },
    }),
  ]);
  if (!student) throw new EnrolmentRefused("Student not found.", 404);
  if (!unit) throw new EnrolmentRefused("Unit not found.", 404);
  const statusIssue = academicStatusProblem(student.academicStatus);
  if (statusIssue) throw new EnrolmentRefused(statusIssue, 409, "ACADEMIC_STATUS");
  if (unit.programmeId !== student.programmeId)
    throw new EnrolmentRefused(
      `${unit.code} is not part of this student's programme.`,
      400,
      "PROGRAMME_MISMATCH",
    );

  let courseId: string | null = null;
  let credits = unit.creditHours;
  if (input.courseId) {
    const course = await prisma.course.findUnique({
      where: { id: input.courseId },
      include: { catalogueEntry: { select: { credits: true } } },
    });
    if (!course || course.unitId !== unit.id)
      throw new EnrolmentRefused(
        "That course does not belong to this unit.",
        400,
        "COURSE_MISMATCH",
      );
    const block = registrationBlock(
      course,
      new Date(),
      await activeEnrolmentCount(course.id, course.unitId),
    );
    // The registrar may enrol into an unpublished course (e.g. before launch) but never past archive, template or capacity.
    if (
      block &&
      !(block.code === "NOT_PUBLISHED" || block.code === "NOT_OPEN" || block.code === "CLOSED")
    )
      throw new EnrolmentRefused(`${course.title}: ${block.message}`, 409, block.code);
    courseId = course.id;
    credits = course.catalogueEntry?.credits ?? unit.creditHours;
  }

  const forUnit = await prisma.enrollment.findMany({
    where: { studentId: student.id, unitId: unit.id },
    select: { id: true, unitId: true, courseId: true, semester: true, status: true },
  });
  const plan = planEnrolment(forUnit, input.semester);
  if (plan.action === "refuse") throw new EnrolmentRefused(plan.message, 409, plan.code);

  if (unit.prerequisiteUnitIds.length > 0 && !input.overridePrerequisite) {
    const done = await prisma.enrollment.findMany({
      where: {
        studentId: student.id,
        unitId: { in: unit.prerequisiteUnitIds },
        status: "completed",
      },
      select: { unitId: true },
    });
    const doneIds = new Set(done.map((e) => e.unitId));
    const missingIds = unit.prerequisiteUnitIds.filter((id) => !doneIds.has(id));
    if (missingIds.length) {
      const missing = await prisma.unit.findMany({
        where: { id: { in: missingIds } },
        select: { code: true, title: true },
      });
      throw new EnrolmentRefused(
        `Prerequisite(s) not yet completed: ${missing.map((u) => `${u.code} (${u.title})`).join(", ")}. Resubmit with the prerequisite override to register anyway.`,
        409,
        "PREREQUISITE",
        { missingPrerequisites: missingIds },
      );
    }
  }

  const enrollment =
    plan.action === "reactivate"
      ? await prisma.enrollment.update({
          where: { id: plan.enrolmentId },
          data: { status: "in_progress", courseId, creditsAtRegistration: credits },
        })
      : await prisma.enrollment.create({
          data: {
            studentId: student.id,
            unitId: unit.id,
            courseId,
            creditsAtRegistration: credits,
            semester: input.semester,
          },
        });

  await prisma.auditLog.create({
    data: {
      userId: input.actorId,
      action: plan.action === "reactivate" ? "ENROLLMENT_REACTIVATED" : "ENROLLMENT_CREATED",
      entityType: "Enrollment",
      entityId: enrollment.id,
      metadata: {
        source: input.source ?? "registrar",
        unitId: unit.id,
        courseId,
        semester: input.semester,
        overridePrerequisite: !!input.overridePrerequisite,
      },
    },
  });
  await recordStatusEvent({
    enrollmentId: enrollment.id,
    fromStatus: plan.action === "reactivate" ? "withdrawn" : null,
    toStatus: "in_progress",
    reason: plan.action === "reactivate" ? "Reactivated" : "Enrolled",
    actorId: input.actorId,
    source: input.source ?? "registrar",
  }); // A32 ENR013
  await syncMoodleEnrolment(enrollment.id, "enrol");
  await notifyEnrolmentChange(enrollment.id, "status", { to: "in_progress" }); // A32 ENR020
  if (unit.vblEnabled) {
    emitPortalEvent({
      eventType: "enrollment.created",
      entityType: "Enrollment",
      entityId: enrollment.id,
      payload: {
        portalStudentId: student.id,
        registrationNumber: student.studentNumber,
        unitId: unit.id,
        unitCode: unit.code,
        semester: enrollment.semester,
      },
    }).catch((err) => console.error("Failed to queue enrollment.created for VBL sync", err));
  }
  return { enrollment, reactivated: plan.action === "reactivate" };
}

/** Enrols many students (by student number) into one unit/course; each row succeeds or is skipped with a reason. */
export async function bulkEnrol(input: {
  studentNumbers: string;
  unitId: string;
  courseId?: string | null;
  semester: string;
  actorId: string;
  overridePrerequisite?: boolean;
}) {
  const parsed = parseStudentNumbers(input.studentNumbers);
  if (!parsed.rows.length) throw new EnrolmentRefused("Paste at least one student number.", 400);
  if (parsed.tooMany)
    throw new EnrolmentRefused("A bulk enrolment is limited to 500 students at a time.", 400);
  const found = await prisma.student.findMany({
    where: { studentNumber: { in: parsed.rows.map((r) => r.studentNumber), mode: "insensitive" } },
    select: { id: true, studentNumber: true },
  });
  const byNumber = new Map(found.map((s) => [s.studentNumber.toLowerCase(), s.id]));
  const outcomes: BulkOutcome[] = [];
  for (const row of parsed.rows) {
    const id = byNumber.get(row.studentNumber.toLowerCase());
    if (!id) {
      outcomes.push({
        studentNumber: row.studentNumber,
        result: "skipped",
        reason: "No student with this number.",
      });
      continue;
    }
    try {
      const r = await enrolStudentInUnit({
        studentId: id,
        unitId: input.unitId,
        courseId: input.courseId,
        semester: input.semester,
        actorId: input.actorId,
        overridePrerequisite: input.overridePrerequisite,
        source: "bulk",
      });
      outcomes.push({
        studentNumber: row.studentNumber,
        result: r.reactivated ? "reactivated" : "enrolled",
      });
    } catch (err) {
      if (err instanceof EnrolmentRefused) {
        // A missing unit/course would fail every row identically; stop and report once.
        if (err.status === 404 && /Unit/.test(err.message)) throw err;
        if (err.code === "COURSE_MISMATCH") throw err;
        outcomes.push({ studentNumber: row.studentNumber, result: "skipped", reason: err.message });
      } else throw err;
    }
  }
  return { outcomes, duplicatesIgnored: parsed.duplicates, summary: summariseBulk(outcomes) };
}

/** Withdraws a live enrolment with audit, Moodle and VBL sync. */
export async function withdrawEnrolment(enrolmentId: string, actorId: string) {
  const enrollment = await prisma.enrollment.findUnique({
    where: { id: enrolmentId },
    include: {
      unit: { select: { vblEnabled: true, code: true } },
      student: { select: { studentNumber: true } },
    },
  });
  if (!enrollment) throw new EnrolmentRefused("Enrollment not found.", 404);
  const problem = withdrawProblem(enrollment.status);
  if (problem) throw new EnrolmentRefused(problem, 409);
  const updated = await prisma.enrollment.update({
    where: { id: enrollment.id },
    data: { status: "withdrawn" },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ENROLLMENT_WITHDRAWN",
      entityType: "Enrollment",
      entityId: enrollment.id,
    },
  });
  await afterWithdrawal(enrollment.id, actorId); // A32 ENR007/013/020: history, Moodle (failures kept), student notified
  return { updated, enrollment };
}

/** Roster for a course (this course's students only), shaped for the screen and the CSV export. */
export async function courseRoster(
  courseId: string,
  includeWithdrawn = false,
): Promise<{ title: string; rows: (RosterSource & { userId: string })[] } | null> {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { id: true, title: true, unitId: true },
  });
  if (!course) return null;
  const enrolments = await prisma.enrollment.findMany({
    where: { unitId: course.unitId, OR: [{ courseId }, { courseId: null }] },
    include: { student: { select: { userId: true, fullName: true, studentNumber: true } } },
  });
  const rows: (RosterSource & { userId: string })[] = enrolments.map((e) => ({
    studentId: e.studentId,
    userId: e.student.userId,
    fullName: e.student.fullName,
    studentNumber: e.student.studentNumber,
    status: e.status,
    semester: e.semester,
    courseId: e.courseId,
    createdAt: e.createdAt,
  }));
  return { title: course.title, rows: buildRoster(rows, courseId, { includeWithdrawn }) };
}
