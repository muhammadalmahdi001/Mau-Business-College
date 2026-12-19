// A32 GRD039 — grades lock automatically on approval (grade-lock.ts) and can also be locked by hand; this service audits both and reports changes after a lock.
import { prisma } from "./prisma.js";
import { lockMessage, lockProblem, lockViolations } from "./grade-ops-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function lockGrades(assessmentId: string, reason: string, actorId: string) {
  const bad = lockProblem(
    reason,
    !!(await prisma.gradeLockRecord.findFirst({
      where: { assessmentId, status: "active" },
      select: { id: true },
    })),
  );
  if (bad) fail(409, bad);
  if (!(await prisma.assessment.findUnique({ where: { id: assessmentId }, select: { id: true } })))
    fail(404, "Assessment not found.");
  const row = await prisma.gradeLockRecord.create({
    data: { assessmentId, reason: reason.trim(), lockedById: actorId },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "GRADES_LOCKED",
      entityType: "Assessment",
      entityId: assessmentId,
    },
  });
  return row;
}
export async function unlockGrades(assessmentId: string, actorId: string) {
  const l = await prisma.gradeLockRecord.findFirst({ where: { assessmentId, status: "active" } });
  if (!l) return fail(404, "Grades are not locked by hand.");
  if (l.lockedById === actorId)
    return fail(403, "A different person must unlock grades you locked.");
  const row = await prisma.gradeLockRecord.update({
    where: { id: l.id },
    data: { status: "released", releasedById: actorId, releasedAt: new Date() },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "GRADES_UNLOCKED",
      entityType: "Assessment",
      entityId: assessmentId,
    },
  });
  return row;
}
/** Used by gradingGate/assessmentGate: a message when a manual lock stands, else null. */
export async function lockedMessageFor(assessmentId: string): Promise<string | null> {
  const l = await prisma.gradeLockRecord.findFirst({
    where: { assessmentId, status: "active" },
    select: { reason: true },
  });
  return l ? lockMessage(l.reason) : null;
}
export async function lockReport(assessmentId: string) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { resultsApprovedAt: true },
  });
  if (!a) return fail(404, "Assessment not found.");
  const manual = await prisma.gradeLockRecord.findFirst({
    where: { assessmentId, status: "active" },
  });
  const lockedAt = a.resultsApprovedAt ?? manual?.createdAt ?? null;
  const subs = await prisma.submission.findMany({
    where: { assessmentId },
    select: { id: true, gradedAt: true },
    take: 5000,
  });
  return {
    locked: !!lockedAt,
    lockedBy: a.resultsApprovedAt ? "approval" : manual ? "manual" : null,
    lockedAt,
    changedAfterLock: lockViolations(subs, lockedAt),
  };
}
