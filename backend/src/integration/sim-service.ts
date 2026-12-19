// A16 (SIM001–SIM030) — database side of lab progress, completion, attempt history, cohort reports and the catalogue.
// Reads only; the Lab's runtime data stays in VirtualLabActivity / VirtualLabAssessmentResult and is never copied into
// academic records except through the approval workflow in lab-results.ts (SIM030).
import { prisma } from "../lib/prisma.js";
import { canReviewUnit, hasGlobalLabAccess, trainerUnitIds, type Reviewer } from "./scope.js";
import {
  activityCatalogue,
  attemptHistory,
  cohortReport,
  labTaskProblem,
  labTaskView,
  unitProgress,
} from "./sim-rules.js";
import { canTeachCourse } from "../lib/course-access.js";

export class SimError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

const resultSelect = {
  id: true,
  unitId: true,
  outcome: true,
  status: true,
  decidedAt: true,
  competencyCode: true,
  feedback: true,
  supersedesResultId: true,
} as const;

/** The signed-in student's progress in every unit where they have lab activity or results, with attempt history. */
export async function myLabProgress(userId: string) {
  const student = await prisma.student.findUnique({ where: { userId }, select: { id: true } });
  if (!student) throw new SimError("No student record for this account.", 404);
  const [activities, results] = await Promise.all([
    prisma.virtualLabActivity.findMany({
      where: { studentId: student.id },
      select: { activityType: true, occurredAt: true, unitId: true },
      take: 5000,
    }),
    prisma.virtualLabAssessmentResult.findMany({
      where: { studentId: student.id },
      select: resultSelect,
    }),
  ]);
  const unitIds = [
    ...new Set([
      ...activities.map((a) => a.unitId).filter(Boolean),
      ...results.map((r) => r.unitId),
    ]),
  ] as string[];
  const units = await prisma.unit.findMany({
    where: { id: { in: unitIds } },
    select: { id: true, code: true, title: true },
  });
  return units.map((u) => ({
    unit: { code: u.code, title: u.title },
    ...unitProgress(
      activities.filter((a) => a.unitId === u.id),
      results.filter((r) => r.unitId === u.id),
    ),
    attemptHistory: attemptHistory(results.filter((r) => r.unitId === u.id)),
  }));
}

async function assertUnit(actor: Reviewer, unitId: string) {
  if (!(await canReviewUnit(actor, unitId)))
    throw new SimError("You can only view Virtual Lab progress for units you teach.", 403);
}

/** Cohort progress and report for one unit (trainer of that unit, or admin). */
export async function unitLabReport(actor: Reviewer, unitId: string) {
  await assertUnit(actor, unitId);
  const [activities, results] = await Promise.all([
    prisma.virtualLabActivity.findMany({
      where: { unitId },
      select: { studentId: true, activityType: true, occurredAt: true, unitId: true },
      take: 20000,
    }),
    prisma.virtualLabAssessmentResult.findMany({
      where: { unitId },
      select: { ...resultSelect, studentId: true },
    }),
  ]);
  const ids = [
    ...new Set([...activities.map((a) => a.studentId), ...results.map((r) => r.studentId)]),
  ];
  const students = await prisma.student.findMany({
    where: { id: { in: ids } },
    select: { id: true, fullName: true, studentNumber: true },
  });
  const rows = students.map((s) => ({
    studentId: s.id,
    activities: activities.filter((a) => a.studentId === s.id),
    results: results.filter((r) => r.studentId === s.id),
  }));
  const report = cohortReport(rows);
  return {
    summary: {
      students: report.students,
      started: report.started,
      notStarted: report.notStarted,
      inProgress: report.inProgress,
      awaitingReview: report.awaitingReview,
      competent: report.competent,
      notYetCompetent: report.notYetCompetent,
      competentPercentOfStarted: report.competentPercentOfStarted,
      avgAttemptsToCompetent: report.avgAttemptsToCompetent,
    },
    students: rows.map((r) => {
      const s = students.find((x) => x.id === r.studentId)!;
      return {
        studentId: s.id,
        fullName: s.fullName,
        studentNumber: s.studentNumber,
        ...unitProgress(r.activities, r.results),
        attemptHistory: attemptHistory(r.results),
      };
    }),
  };
}

/** Activity types in use, limited to the units the actor may see. */
export async function labCatalogue(actor: Reviewer) {
  const scope = hasGlobalLabAccess(actor) ? undefined : await trainerUnitIds(actor.id);
  const rows = await prisma.virtualLabActivity.findMany({
    where: scope ? { unitId: { in: scope } } : {},
    select: { activityType: true, occurredAt: true, unitId: true },
    take: 50000,
  });
  return activityCatalogue(rows);
}

/** AI role-play sessions: a trainer may open or score only sessions of students on units they teach; officers and admins see all. */
export async function canReviewSessionOf(actor: Reviewer, studentUserId: string): Promise<boolean> {
  if (["EXAMINATION_OFFICER", "SUPER_ADMIN"].includes(actor.role)) return true;
  if (actor.role !== "TRAINER") return false;
  const units = await trainerUnitIds(actor.id);
  if (!units.length) return false;
  const student = await prisma.student.findUnique({
    where: { userId: studentUserId },
    select: { id: true },
  });
  if (!student) return false;
  const enrolled = await prisma.course.findFirst({
    where: {
      unitId: { in: units },
      trainer: { userId: actor.id },
      enrollments: { some: { studentId: student.id } },
    },
    select: { id: true },
  });
  return enrolled !== null;
}

/** Units the actor may report on: a trainer's own units, or every unit for an admin. */
export async function reportableUnits(actor: Reviewer) {
  const scope = hasGlobalLabAccess(actor) ? undefined : await trainerUnitIds(actor.id);
  return prisma.unit.findMany({
    where: scope ? { id: { in: scope } } : {},
    select: { id: true, code: true, title: true },
    orderBy: { code: "asc" },
    take: 500,
  });
}

/**
 * A21 (SIM012) — a trainer (or admin) sets which assessment of the unit is its Virtual Lab task. Same mapping the admin screen edits
 * (IntegrationGradebookMapping), so approved lab results post into it; an existing mapping keeps its score percentages.
 */
export async function assignLabTask(actor: Reviewer, unitId: string, assessmentId: string) {
  await assertUnit(actor, unitId);
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: {
      id: true,
      title: true,
      isDraft: true,
      courseId: true,
      course: { select: { unitId: true } },
    },
  });
  if (!a) throw new SimError("Assessment not found.", 404);
  const mayTeach =
    hasGlobalLabAccess(actor) ||
    (await canTeachCourse({ id: actor.id, role: actor.role }, a.courseId));
  const problem = labTaskProblem({
    assessmentUnitId: a.course?.unitId ?? null,
    unitId,
    mayTeachAssessmentCourse: mayTeach,
    assessmentIsDraft: a.isDraft,
  });
  if (problem)
    throw new SimError(
      problem,
      problem.includes("Publish") ? 409 : problem.includes("only set") ? 403 : 400,
    );
  const mapping = await prisma.integrationGradebookMapping.upsert({
    where: { unitId },
    create: { unitId, assessmentId, createdById: actor.id },
    update: { assessmentId },
  });
  await prisma.auditLog
    .create({
      data: {
        userId: actor.id,
        action: "VBL_LAB_TASK_SET",
        entityType: "Unit",
        entityId: unitId,
        metadata: { assessmentId, title: a.title },
      },
    })
    .catch(() => undefined);
  return { mapping, assessmentTitle: a.title };
}

/** A21 (SIM012) — lab tasks for the signed-in student: units they are enrolled in that have a task, with progress so far. */
export async function myLabTasks(userId: string) {
  const student = await prisma.student.findUnique({ where: { userId }, select: { id: true } });
  if (!student) throw new SimError("No student record for this account.", 404);
  const maps = await prisma.integrationGradebookMapping.findMany({
    where: { unit: { courses: { some: { enrollments: { some: { studentId: student.id } } } } } },
    select: {
      unitId: true,
      unit: { select: { code: true, title: true } },
      assessment: { select: { title: true, closesAt: true, scheduledAt: true } },
    },
    take: 200,
  });
  if (!maps.length) return [];
  const unitIds = maps.map((m) => m.unitId);
  const [activities, results] = await Promise.all([
    prisma.virtualLabActivity.findMany({
      where: { studentId: student.id, unitId: { in: unitIds } },
      select: { activityType: true, occurredAt: true, unitId: true },
      take: 5000,
    }),
    prisma.virtualLabAssessmentResult.findMany({
      where: { studentId: student.id, unitId: { in: unitIds } },
      select: resultSelect,
    }),
  ]);
  return maps.map((m) =>
    labTaskView({
      unitCode: m.unit.code,
      unitTitle: m.unit.title,
      assessmentTitle: m.assessment.title,
      dueAt: m.assessment.closesAt ?? m.assessment.scheduledAt ?? null,
      status: unitProgress(
        activities.filter((a) => a.unitId === m.unitId),
        results.filter((r) => r.unitId === m.unitId),
      ).status,
    }),
  );
}

/** A21 (SIM012) — the current lab task of a unit and the published assessments the actor could choose instead. */
export async function labTaskOptions(actor: Reviewer, unitId: string) {
  await assertUnit(actor, unitId);
  const [mapping, assessments] = await Promise.all([
    prisma.integrationGradebookMapping.findUnique({
      where: { unitId },
      select: { assessmentId: true },
    }),
    prisma.assessment.findMany({
      where: { isDraft: false, course: { unitId } },
      select: { id: true, title: true, courseId: true, course: { select: { title: true } } },
      orderBy: { title: "asc" },
      take: 200,
    }),
  ]);
  const allowed: typeof assessments = [];
  for (const a of assessments)
    if (
      hasGlobalLabAccess(actor) ||
      (await canTeachCourse({ id: actor.id, role: actor.role }, a.courseId))
    )
      allowed.push(a);
  return {
    currentAssessmentId: mapping?.assessmentId ?? null,
    options: allowed.map((a) => ({ id: a.id, title: a.title, course: a.course.title })),
  };
}
