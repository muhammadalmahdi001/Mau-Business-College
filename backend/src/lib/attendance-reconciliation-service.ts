// A33 ATT018 — reconcile a course register against its enrolments and flag mismatches; every run is kept.
import { prisma } from "./prisma.js";
import { reconcileRegister, type ReconRecord } from "./a33-registry-rules.js";
import { audit, enrolledStudentIds, fail } from "./a33-kit.js";
import { sessionDay } from "./attendance-rules.js";

export async function runReconciliation(courseId: string, from: Date, to: Date, actorId: string) {
  if (to.getTime() < from.getTime()) fail(400, "The end date is before the start date.");
  if (to.getTime() - from.getTime() > 120 * 86_400_000)
    fail(400, "Reconcile at most 120 days at a time.");
  const enrolled = await enrolledStudentIds(courseId);
  const rows = await prisma.attendanceRecord.findMany({
    where: { courseId, sessionDate: { gte: sessionDay(from), lte: sessionDay(to) } },
    select: { studentId: true, sessionDate: true, status: true, present: true },
    take: 50_000,
  });
  const records: ReconRecord[] = rows.map((r) => ({
    studentId: r.studentId,
    day: r.sessionDate.toISOString().slice(0, 10),
    status: r.status,
    present: r.present,
  }));
  // a "held" session is a day where at least half of the roster has a record
  const perDay = new Map<string, number>();
  for (const r of records) perDay.set(r.day, (perDay.get(r.day) ?? 0) + 1);
  const sessionDays = [...perDay]
    .filter(([, n]) => enrolled.length > 0 && n >= enrolled.length / 2)
    .map(([d]) => d);
  const findings = reconcileRegister(records, enrolled, sessionDays);
  const run = await prisma.attendanceReconciliationRun.create({
    data: {
      courseId,
      fromDate: from,
      toDate: to,
      findings: findings.slice(0, 500) as unknown as object,
      mismatches: findings.length,
      createdById: actorId,
    },
  });
  await audit(actorId, "ATTENDANCE_RECONCILED", "AttendanceReconciliationRun", run.id, {
    mismatches: findings.length,
  });
  return {
    ...run,
    summary: findings.reduce<Record<string, number>>(
      (m, f) => ({ ...m, [f.kind]: (m[f.kind] ?? 0) + 1 }),
      {},
    ),
  };
}
export const reconciliationHistory = (courseId: string) =>
  prisma.attendanceReconciliationRun.findMany({
    where: { courseId },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
