// A32 ENR015 — late-enrolment workflow: student or registry requests, registrar approves (which enrols) or refuses with a reason.
import { prisma } from "./prisma.js";
import { lateDecisionProblem, lateRequestProblem, lateness } from "./enrolment-ops-rules.js";
import { enrolStudentInUnit, EnrolmentRefused } from "./enrolment-service-db.js";
import { notifyEnrolmentChange } from "./enrolment-change-notifier-service.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

async function semesterStart(programmeId: string, now: Date): Promise<Date | null> {
  const cfg = await prisma.semesterConfig.findFirst({
    where: { programmeId, startDate: { lte: now } },
    orderBy: { startDate: "desc" },
    select: { startDate: true },
  });
  return cfg?.startDate ?? null;
}

export async function requestLateEnrolment(
  input: {
    studentId: string;
    unitId: string;
    courseId?: string | null;
    semester: string;
    reason: string;
  },
  actorId: string,
) {
  const unit = await prisma.unit.findUnique({
    where: { id: input.unitId },
    select: { programmeId: true },
  });
  if (!unit) return fail(404, "Unit not found.");
  const start = await semesterStart(unit.programmeId, new Date());
  const late = lateness(start, new Date());
  if (!late.late)
    fail(409, "Enrolment is still open for this semester, so no late request is needed.");
  const bad = lateRequestProblem({ reason: input.reason, daysLate: late.daysLate });
  if (bad) fail(400, bad);
  if (
    await prisma.enrolmentLateRequest.findFirst({
      where: {
        studentId: input.studentId,
        unitId: input.unitId,
        semester: input.semester,
        status: "pending",
      },
      select: { id: true },
    })
  )
    fail(409, "A late-enrolment request for this unit is already waiting.");
  const row = await prisma.enrolmentLateRequest.create({
    data: {
      studentId: input.studentId,
      unitId: input.unitId,
      courseId: input.courseId ?? null,
      semester: input.semester,
      reason: input.reason.trim(),
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ENROLMENT_LATE_REQUESTED",
      entityType: "EnrolmentLateRequest",
      entityId: row.id,
      metadata: { daysLate: late.daysLate },
    },
  });
  return row;
}

export async function decideLateRequest(
  id: string,
  approve: boolean,
  note: string | null,
  actorId: string,
) {
  const r = await prisma.enrolmentLateRequest.findUnique({ where: { id } });
  if (!r) return fail(404, "Request not found.");
  const bad = lateDecisionProblem(r.status, approve, note);
  if (bad) fail(409, bad);
  let enrollmentId: string | null = null;
  if (approve) {
    try {
      const out = await enrolStudentInUnit({
        studentId: r.studentId,
        unitId: r.unitId,
        courseId: r.courseId,
        semester: r.semester,
        actorId,
        source: "late_approved",
      });
      enrollmentId = out.enrollment.id;
    } catch (err) {
      if (err instanceof EnrolmentRefused) fail(err.status, err.message);
      throw err;
    }
  }
  const row = await prisma.enrolmentLateRequest.update({
    where: { id },
    data: {
      status: approve ? "approved" : "rejected",
      decidedById: actorId,
      decisionNote: note?.trim() || null,
      decidedAt: new Date(),
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: approve ? "ENROLMENT_LATE_APPROVED" : "ENROLMENT_LATE_REFUSED",
      entityType: "EnrolmentLateRequest",
      entityId: id,
    },
  });
  if (enrollmentId) await notifyEnrolmentChange(enrollmentId, "late_decision", { approved: true });
  else {
    const st = await prisma.student.findUnique({
      where: { id: r.studentId },
      select: { userId: true },
    });
    if (st)
      await prisma.notification.create({
        data: {
          userId: st.userId,
          channel: "in_app",
          title: "Late enrolment not approved",
          body: note?.trim() || "Your late enrolment request was not approved.",
          sentAt: new Date(),
        },
      });
  }
  return row;
}

export async function listLateRequests(status?: string) {
  const rows = await prisma.enrolmentLateRequest.findMany({
    where: status ? { status } : {},
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const st = await prisma.student.findMany({
    where: { id: { in: rows.map((r) => r.studentId) } },
    select: { id: true, studentNumber: true, fullName: true },
  });
  const un = await prisma.unit.findMany({
    where: { id: { in: rows.map((r) => r.unitId) } },
    select: { id: true, code: true },
  });
  const s = new Map(st.map((x) => [x.id, x]));
  const u = new Map(un.map((x) => [x.id, x.code]));
  return rows.map((r) => ({
    ...r,
    studentNumber: s.get(r.studentId)?.studentNumber ?? "",
    studentName: s.get(r.studentId)?.fullName ?? "",
    unitCode: u.get(r.unitId) ?? "",
  }));
}
