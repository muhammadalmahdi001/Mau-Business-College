// A32 CER006 — certificate eligibility: a rule per course (completion, minimum grade, minimum attendance, no holds) evaluated from live data, with plain reasons when not met.
import { prisma } from "./prisma.js";
import {
  DEFAULT_CERT_RULE,
  certRuleProblem,
  eligibilityReasons,
  type CertRule,
} from "./certificate-ops-rules.js";
import { attendanceRate } from "./attendance-rules.js";
import { buildGradebook } from "./gradebook-service.js";
import { certificateAttendanceBlock } from "./attendance-policy-gate-service.js"; // A32 ATT023

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function getRule(courseId: string): Promise<CertRule> {
  const r = await prisma.certificateRule.findUnique({ where: { courseId } });
  return r
    ? {
        requireCompletion: r.requireCompletion,
        minGradePercent: r.minGradePercent,
        minAttendancePercent: r.minAttendancePercent,
        blockOnHold: r.blockOnHold,
      }
    : DEFAULT_CERT_RULE;
}
export async function setRule(courseId: string, input: Partial<CertRule>, actorId: string) {
  const bad = certRuleProblem(input);
  if (bad) fail(400, bad);
  if (!(await prisma.course.findUnique({ where: { id: courseId }, select: { id: true } })))
    fail(404, "Course not found.");
  const cur = await getRule(courseId);
  const data = {
    requireCompletion: input.requireCompletion ?? cur.requireCompletion,
    minGradePercent:
      input.minGradePercent === undefined ? cur.minGradePercent : input.minGradePercent,
    minAttendancePercent:
      input.minAttendancePercent === undefined
        ? cur.minAttendancePercent
        : input.minAttendancePercent,
    blockOnHold: input.blockOnHold ?? cur.blockOnHold,
    updatedById: actorId,
  };
  const row = await prisma.certificateRule.upsert({
    where: { courseId },
    create: { courseId, ...data },
    update: { ...data, updatedAt: new Date() },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "CERTIFICATE_RULE_SET",
      entityType: "Course",
      entityId: courseId,
      metadata: data as object,
    },
  });
  return row;
}
export async function evaluateEligibility(studentId: string, courseId: string) {
  const [course, student] = await Promise.all([
    prisma.course.findUnique({ where: { id: courseId }, select: { unitId: true } }),
    prisma.student.findUnique({ where: { id: studentId }, select: { userId: true } }),
  ]);
  if (!course || !student) return fail(404, "Course or student not found.");
  const rule = await getRule(courseId);
  const enrol = await prisma.enrollment.findFirst({
    where: { studentId, unitId: course.unitId },
    orderBy: { createdAt: "desc" },
    select: { id: true, status: true },
  });
  const [hold, withheld, att] = await Promise.all([
    enrol
      ? prisma.enrolmentAccessHold.findFirst({
          where: { enrollmentId: enrol.id, status: "active" },
          select: { id: true },
        })
      : null,
    prisma.examResultHold.findFirst({
      where: {
        studentUserId: student.userId,
        status: "active",
        assessmentId: {
          in: (await prisma.assessment.findMany({ where: { courseId }, select: { id: true } })).map(
            (a) => a.id,
          ),
        },
      },
      select: { id: true },
    }),
    rule.minAttendancePercent !== null
      ? prisma.attendanceRecord.findMany({
          where: { studentId, courseId },
          select: { status: true, present: true },
        })
      : [],
  ]);
  let percent: number | null = null;
  if (rule.minGradePercent !== null) {
    const gb = await buildGradebook(courseId, { forUserId: student.userId });
    percent = gb?.rows[0]?.overall.percent ?? null;
  }
  const reasons = eligibilityReasons({
    rule,
    enrollmentStatus: enrol?.status ?? null,
    percent,
    attendanceRate: rule.minAttendancePercent !== null ? attendanceRate(att).rate : null,
    hasHold: !!hold,
    resultsWithheld: !!withheld,
  });
  const attPolicy = await certificateAttendanceBlock(student.userId, courseId); // A32 ATT023: the institution-wide attendance minimum
  if (attPolicy && !reasons.some((r) => r.startsWith("Attendance is"))) reasons.push(attPolicy);
  return { eligible: reasons.length === 0, reasons, rule, percent };
}
