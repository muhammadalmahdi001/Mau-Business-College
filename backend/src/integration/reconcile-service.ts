import { prisma } from "../lib/prisma.js";
import { reconcileUnit } from "./reconcile-rules.js";

export class ReconcileError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

/** Reads one VBL-enabled unit's enrolments, events, results and activity and returns the reconciliation. */
export async function reconcileUnitData(unitId: string, now: Date = new Date()) {
  const unit = await prisma.unit.findUnique({
    where: { id: unitId },
    select: { id: true, code: true, title: true, vblEnabled: true },
  });
  if (!unit) throw new ReconcileError("Unit not found.", 404);
  if (!unit.vblEnabled)
    throw new ReconcileError("This unit is not enabled for the Virtual Business Lab.", 409);

  const [enrolments, results, activity, mapping] = await Promise.all([
    prisma.enrollment.findMany({
      where: { unitId, status: "in_progress" },
      select: { id: true, studentId: true },
      take: 5000,
    }),
    prisma.virtualLabAssessmentResult.findMany({
      where: { unitId },
      select: { id: true, studentId: true, status: true, postedAt: true, decidedAt: true },
      take: 5000,
    }),
    prisma.virtualLabActivity.findMany({
      where: { unitId },
      select: { studentId: true },
      distinct: ["studentId"],
      take: 5000,
    }),
    prisma.integrationGradebookMapping.findUnique({ where: { unitId }, select: { id: true } }),
  ]);
  const enrolmentIds = enrolments.map((e) => e.id);
  const sent = enrolmentIds.length
    ? await prisma.integrationEvent.findMany({
        where: {
          direction: "PORTAL_TO_VBL",
          eventType: "enrollment.created",
          status: "SENT",
          entityId: { in: enrolmentIds },
        },
        select: { entityId: true },
      })
    : [];
  const reversedIds = results.filter((r) => r.status === "REVERSED").map((r) => r.id);
  const subs = reversedIds.length
    ? await prisma.submission.findMany({
        where: { vblResultId: { in: reversedIds } },
        select: { vblResultId: true, score: true },
      })
    : [];
  const scoreOf = new Map(subs.map((s) => [s.vblResultId as string, s.score as number | null]));

  const report = reconcileUnit({
    unitId,
    hasGradebookMapping: mapping !== null,
    now,
    enrolments,
    sentEnrolmentIds: new Set(sent.map((s) => s.entityId as string)),
    results: results.map((r) => ({ ...r, submissionScore: scoreOf.get(r.id) ?? null })),
    activityStudentIds: activity.map((a) => a.studentId),
  });
  return {
    unit: { id: unit.id, code: unit.code, title: unit.title },
    checkedAt: now.toISOString(),
    checked: {
      enrolments: enrolments.length,
      results: results.length,
      activeStudents: activity.length,
    },
    ...report,
  };
}
