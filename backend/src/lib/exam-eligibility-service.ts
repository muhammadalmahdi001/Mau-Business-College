// A33 EXM004 — one eligibility decision for sitting an exam: enrolment access, attendance minimum, identity, overdue fees and attempts. Wired into the take route; also marks registrations ineligible.
import { prisma } from "./prisma.js";
import {
  DEFAULT_ELIGIBILITY,
  eligibilityDecision,
  normaliseEligibility,
  type EligibilityPolicy,
} from "./a33-exam-rules.js";
import { audit, fail } from "./a33-kit.js";
import { decideCourseAccess } from "./enrolment-access-policy-service.js";
import { examAttendanceBlock } from "./attendance-policy-gate-service.js";
import { identityBlock } from "./exam-identity-service.js";

const KEY = "exam.eligibility";
export async function getEligibilityPolicy(): Promise<EligibilityPolicy> {
  const row = await prisma.systemSetting.findUnique({ where: { key: KEY } }).catch(() => null);
  return row ? normaliseEligibility(row.value) : DEFAULT_ELIGIBILITY;
}
export async function saveEligibilityPolicy(input: unknown, actorId: string) {
  const value = normaliseEligibility(input);
  await prisma.systemSetting.upsert({
    where: { key: KEY },
    create: { key: KEY, value: value as object, updatedById: actorId },
    update: { value: value as object, updatedById: actorId },
  });
  await audit(actorId, "EXAM_ELIGIBILITY_POLICY_CHANGED", "SystemSetting", KEY, value);
  return value;
}
export async function overdueBalance(studentId: string): Promise<number> {
  const rows = await prisma.invoice.findMany({
    where: {
      studentId,
      status: { in: ["unpaid", "partial", "overdue"] },
      dueDate: { lt: new Date() },
    },
    select: { amountDue: true, amountPaid: true },
  });
  return rows.reduce((t, r) => t + Math.max(0, Number(r.amountDue) - Number(r.amountPaid)), 0);
}
export async function checkEligibility(userId: string, assessmentId: string) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { courseId: true, maxAttempts: true },
  });
  if (!a) return fail(404, "Assessment not found.");
  const student = await prisma.student.findUnique({ where: { userId }, select: { id: true } });
  const [policy, access, attendance, identity, used, outstanding] = await Promise.all([
    getEligibilityPolicy(),
    decideCourseAccess(userId, a.courseId, { log: false }),
    examAttendanceBlock(userId, assessmentId),
    identityBlock(assessmentId, userId),
    prisma.submission.count({ where: { assessmentId, studentUserId: userId } }),
    student ? overdueBalance(student.id) : Promise.resolve(0),
  ]);
  const d = eligibilityDecision(
    {
      enrolmentAllowed: access.allowed,
      enrolmentReason: access.studentMessage,
      attendanceBlock: attendance,
      identityBlock: identity,
      outstanding,
      attemptsLeft: used < (a.maxAttempts ?? 1),
    },
    policy,
  );
  return { ...d, checkedAt: new Date().toISOString() };
}
/** Take-route gate: the first reason, or null when the candidate may sit. */
export async function eligibilityBlock(
  userId: string,
  assessmentId: string,
): Promise<string | null> {
  const d = await checkEligibility(userId, assessmentId);
  return d.eligible ? null : d.reasons[0];
}
/** Registry view: run the check for every registered candidate and mark registrations ineligible/registered accordingly. */
export async function eligibilityRoll(assessmentId: string, actorId: string) {
  const regs = await prisma.examRegistration.findMany({
    where: { assessmentId, status: { in: ["registered", "ineligible"] } },
    take: 2000,
  });
  const students = await prisma.student.findMany({
    where: { id: { in: regs.map((r) => r.studentId) } },
    select: { id: true, userId: true, fullName: true },
  });
  const out: { studentId: string; fullName: string; eligible: boolean; reasons: string[] }[] = [];
  for (const s of students) {
    const d = await checkEligibility(s.userId, assessmentId);
    out.push({ studentId: s.id, fullName: s.fullName, eligible: d.eligible, reasons: d.reasons });
    await prisma.examRegistration.update({
      where: { assessmentId_studentId: { assessmentId, studentId: s.id } },
      data: d.eligible
        ? { status: "registered", reason: null }
        : { status: "ineligible", reason: d.reasons[0].slice(0, 200) },
    });
  }
  await audit(actorId, "EXAM_ELIGIBILITY_ROLL_RUN", "Assessment", assessmentId, {
    ineligible: out.filter((o) => !o.eligible).length,
  });
  return { total: out.length, ineligible: out.filter((o) => !o.eligible).length, rows: out };
}
