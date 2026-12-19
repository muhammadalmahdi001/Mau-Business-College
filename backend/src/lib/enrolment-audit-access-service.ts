// A32 ENR017 — time-limited, purpose-stated access for auditors (QA, external examiners) to one student's or one course's enrolment view.
import { prisma } from "./prisma.js";
import { auditAccessActive, auditAccessProblem } from "./enrolment-ops-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function grantAuditAccess(
  input: {
    auditorUserId: string;
    studentId?: string | null;
    courseId?: string | null;
    purpose: string;
    expiresAt: Date;
  },
  actorId: string,
) {
  const bad = auditAccessProblem(input);
  if (bad) fail(400, bad);
  if (input.auditorUserId === actorId) fail(403, "You cannot grant audit access to yourself.");
  const auditor = await prisma.user.findUnique({
    where: { id: input.auditorUserId },
    select: { role: true },
  });
  if (!auditor) fail(404, "Auditor not found.");
  if (
    ![
      "QA_OFFICER",
      "EXTERNAL_EXAMINER",
      "REGISTRAR",
      "PRINCIPAL",
      "AUDITOR",
      "REGULATORY_INSPECTOR",
    ].includes(auditor!.role)
  )
    fail(400, "Audit access is for auditors, QA officers, examiners and registry staff only.");
  const row = await prisma.enrolmentAuditAccess.create({
    data: {
      auditorUserId: input.auditorUserId,
      studentId: input.studentId ?? null,
      courseId: input.courseId ?? null,
      purpose: input.purpose.trim(),
      grantedById: actorId,
      expiresAt: input.expiresAt,
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ENROLMENT_AUDIT_ACCESS_GRANTED",
      entityType: "EnrolmentAuditAccess",
      entityId: row.id,
      metadata: { auditorUserId: input.auditorUserId },
    },
  });
  return row;
}
export async function revokeAuditAccess(id: string, actorId: string) {
  const g = await prisma.enrolmentAuditAccess.findUnique({ where: { id } });
  if (!g || g.revokedAt) return fail(404, "Audit access not found.");
  const row = await prisma.enrolmentAuditAccess.update({
    where: { id },
    data: { revokedAt: new Date() },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ENROLMENT_AUDIT_ACCESS_REVOKED",
      entityType: "EnrolmentAuditAccess",
      entityId: id,
    },
  });
  return row;
}
export async function listAuditAccess() {
  const rows = await prisma.enrolmentAuditAccess.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const users = await prisma.user.findMany({
    where: { id: { in: rows.map((r) => r.auditorUserId) } },
    select: { id: true, email: true },
  });
  const m = new Map(users.map((u) => [u.id, u.email]));
  const now = new Date();
  return rows.map((r) => ({
    ...r,
    auditorEmail: m.get(r.auditorUserId) ?? "",
    active: auditAccessActive(r, now),
  }));
}
/** Used by course-access.ts: may this auditor read the course content right now? */
export async function hasActiveAuditAccess(userId: string, courseId: string): Promise<boolean> {
  const now = new Date();
  const grants = await prisma.enrolmentAuditAccess.findMany({
    where: { auditorUserId: userId, revokedAt: null, expiresAt: { gt: now } },
    select: { courseId: true, studentId: true },
    take: 50,
  });
  if (grants.length === 0) return false;
  if (grants.some((g) => g.courseId === courseId)) return true;
  const studentIds = grants.map((g) => g.studentId).filter(Boolean) as string[];
  if (studentIds.length === 0) return false;
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { unitId: true },
  });
  if (!course) return false;
  return !!(await prisma.enrollment.findFirst({
    where: { studentId: { in: studentIds }, unitId: course.unitId },
    select: { id: true },
  }));
}
