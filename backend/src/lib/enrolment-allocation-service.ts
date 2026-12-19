// A32 ENR006 — places an enrolment in a cohort and class group, and reports headcount per group.
import { prisma } from "./prisma.js";
import { allocationProblem, groupCounts } from "./enrolment-ops-rules.js";
import { notifyEnrolmentChange } from "./enrolment-change-notifier-service.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function allocate(
  enrollmentId: string,
  input: { cohortCode?: string | null; classGroup?: string | null },
  actorId: string,
) {
  const bad = allocationProblem(input);
  if (bad) fail(400, bad);
  if (!(await prisma.enrollment.findUnique({ where: { id: enrollmentId }, select: { id: true } })))
    fail(404, "Enrolment not found.");
  const data = {
    cohortCode: input.cohortCode?.trim().toUpperCase() || null,
    classGroup: input.classGroup?.trim() || null,
    allocatedById: actorId,
  };
  const row = await prisma.enrolmentAllocation.upsert({
    where: { enrollmentId },
    create: { enrollmentId, ...data },
    update: { ...data, updatedAt: new Date() },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ENROLMENT_ALLOCATED",
      entityType: "Enrollment",
      entityId: enrollmentId,
      metadata: { cohortCode: data.cohortCode, classGroup: data.classGroup },
    },
  });
  await notifyEnrolmentChange(enrollmentId, "allocated", {
    to: [data.cohortCode, data.classGroup].filter(Boolean).join(" / "),
  });
  return row;
}
export async function allocationSummary(unitId?: string) {
  const rows = await prisma.enrolmentAllocation.findMany({
    where: unitId
      ? {
          enrollmentId: {
            in: (
              await prisma.enrollment.findMany({
                where: { unitId },
                select: { id: true },
                take: 5000,
              })
            ).map((e) => e.id),
          },
        }
      : {},
    select: { cohortCode: true, classGroup: true },
    take: 5000,
  });
  return groupCounts(rows);
}
/** Members of one cohort/class, for rosters. */
export async function members(cohortCode: string, classGroup?: string) {
  const rows = await prisma.enrolmentAllocation.findMany({
    where: { cohortCode: cohortCode.toUpperCase(), ...(classGroup ? { classGroup } : {}) },
    take: 1000,
  });
  const enr = await prisma.enrollment.findMany({
    where: { id: { in: rows.map((r) => r.enrollmentId) } },
    select: {
      id: true,
      status: true,
      student: { select: { studentNumber: true, fullName: true } },
      unit: { select: { code: true } },
    },
  });
  return enr.map((e) => ({
    enrollmentId: e.id,
    status: e.status,
    studentNumber: e.student.studentNumber,
    studentName: e.student.fullName,
    unitCode: e.unit.code,
  }));
}
