// A32 ENR018 (suspend), ENR019 (restore), ENR028 (the student is told why) — course-access restrictions on one enrolment.
import { prisma } from "./prisma.js";
import {
  HOLD_REASONS,
  holdProblem,
  liftProblem,
  studentExplanation,
} from "./enrolment-ops-rules.js";
import { notifyEnrolmentChange } from "./enrolment-change-notifier-service.js";
import { invalidateAccessCache } from "./enrolment-access-policy-service.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export const holdReasonList = () =>
  Object.entries(HOLD_REASONS).map(([code, v]) => ({
    code,
    label: v.label,
    studentMessage: v.student,
  }));

export async function placeHold(
  enrollmentId: string,
  input: { reasonCode: string; staffNote?: string | null; studentMessage?: string | null },
  actorId: string,
) {
  const bad = holdProblem(input);
  if (bad) fail(400, bad);
  if (!(await prisma.enrollment.findUnique({ where: { id: enrollmentId }, select: { id: true } })))
    fail(404, "Enrolment not found.");
  if (
    await prisma.enrolmentAccessHold.findFirst({
      where: { enrollmentId, status: "active" },
      select: { id: true },
    })
  )
    fail(409, "Access is already restricted for this enrolment. Lift that restriction first.");
  const message = studentExplanation(input.reasonCode, input.studentMessage);
  const row = await prisma.enrolmentAccessHold.create({
    data: {
      enrollmentId,
      reasonCode: input.reasonCode,
      staffNote: input.staffNote?.trim() || null,
      studentMessage: message,
      placedById: actorId,
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ENROLMENT_ACCESS_SUSPENDED",
      entityType: "Enrollment",
      entityId: enrollmentId,
      metadata: { reasonCode: input.reasonCode, holdId: row.id },
    },
  });
  invalidateAccessCache();
  await notifyEnrolmentChange(enrollmentId, "suspended", { message });
  return row;
}

export async function liftHold(holdId: string, note: string, actorId: string) {
  const h = await prisma.enrolmentAccessHold.findUnique({ where: { id: holdId } });
  if (!h) return fail(404, "Restriction not found.");
  const bad = liftProblem(h, note);
  if (bad) fail(409, bad);
  const row = await prisma.enrolmentAccessHold.update({
    where: { id: holdId },
    data: { status: "lifted", liftedById: actorId, liftNote: note.trim(), liftedAt: new Date() },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ENROLMENT_ACCESS_RESTORED",
      entityType: "Enrollment",
      entityId: h.enrollmentId,
      metadata: { holdId },
    },
  });
  invalidateAccessCache();
  await notifyEnrolmentChange(h.enrollmentId, "restored");
  return row;
}

export async function listHolds(filter: { status?: string; enrollmentId?: string }) {
  const rows = await prisma.enrolmentAccessHold.findMany({
    where: {
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.enrollmentId ? { enrollmentId: filter.enrollmentId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const enr = await prisma.enrollment.findMany({
    where: { id: { in: rows.map((r) => r.enrollmentId) } },
    select: {
      id: true,
      student: { select: { studentNumber: true, fullName: true } },
      unit: { select: { code: true } },
    },
  });
  const by = new Map(enr.map((e) => [e.id, e]));
  return rows.map((r) => {
    const e = by.get(r.enrollmentId);
    return {
      ...r,
      studentNumber: e?.student.studentNumber ?? "",
      studentName: e?.student.fullName ?? "",
      unitCode: e?.unit.code ?? "",
    };
  });
}
