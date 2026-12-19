// A32 ATT004 (request) and ATT005 (approval) — a student or trainer asks for a status to be corrected; a different authorised person decides; approval rewrites the record with history.
import { prisma } from "./prisma.js";
import { correctionDecisionProblem, correctionProblem } from "./attendance-ops-rules.js";
import { getAttendancePolicy } from "./attendance-policy-service.js";
import { sessionDay, statusOf } from "./attendance-rules.js";
import { logChanges } from "./attendance-change-log-service.js";
import { canTeachCourse } from "./course-access.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function requestCorrection(
  input: {
    studentId: string;
    courseId: string;
    sessionDate: Date;
    toStatus: string;
    reason: string;
  },
  actorId: string,
) {
  const day = sessionDay(input.sessionDate);
  const rec = await prisma.attendanceRecord.findUnique({
    where: {
      studentId_courseId_sessionDate: {
        studentId: input.studentId,
        courseId: input.courseId,
        sessionDate: day,
      },
    },
    select: { status: true, present: true },
  });
  const bad = correctionProblem(
    { toStatus: input.toStatus, reason: input.reason, sessionDate: day, hadRecord: !!rec },
    await getAttendancePolicy(),
    new Date(),
  );
  if (bad) fail(400, bad);
  const from = rec ? statusOf(rec) : null;
  if (from === input.toStatus) fail(409, "The record already has that status.");
  if (
    await prisma.attendanceCorrectionRequest.findFirst({
      where: {
        studentId: input.studentId,
        courseId: input.courseId,
        sessionDate: day,
        status: "pending",
      },
      select: { id: true },
    })
  )
    fail(409, "A correction for that session is already waiting.");
  const row = await prisma.attendanceCorrectionRequest.create({
    data: {
      studentId: input.studentId,
      courseId: input.courseId,
      sessionDate: day,
      fromStatus: from,
      toStatus: input.toStatus,
      reason: input.reason.trim(),
      requestedById: actorId,
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ATTENDANCE_CORRECTION_REQUESTED",
      entityType: "AttendanceCorrectionRequest",
      entityId: row.id,
    },
  });
  return row;
}
export async function decideCorrection(
  id: string,
  approve: boolean,
  note: string | null,
  actor: { id: string; role: string },
) {
  const r = await prisma.attendanceCorrectionRequest.findUnique({ where: { id } });
  if (!r) return fail(404, "Request not found.");
  const bad = correctionDecisionProblem(r, actor.id, approve, note);
  if (bad) fail(409, bad);
  if (
    !["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"].includes(actor.role) &&
    !(await canTeachCourse(actor, r.courseId))
  )
    fail(403, "Only a trainer of this course or the registry can decide this.");
  if (approve) {
    await prisma.attendanceRecord.upsert({
      where: {
        studentId_courseId_sessionDate: {
          studentId: r.studentId,
          courseId: r.courseId,
          sessionDate: r.sessionDate,
        },
      },
      update: {
        status: r.toStatus,
        present: r.toStatus === "PRESENT" || r.toStatus === "LATE",
        recordedById: actor.id,
        note: `Corrected: ${r.reason}`.slice(0, 500),
      },
      create: {
        studentId: r.studentId,
        courseId: r.courseId,
        sessionDate: r.sessionDate,
        status: r.toStatus,
        present: r.toStatus === "PRESENT" || r.toStatus === "LATE",
        recordedById: actor.id,
        note: `Corrected: ${r.reason}`.slice(0, 500),
      },
    });
    await logChanges(
      r.courseId,
      r.sessionDate,
      new Map(r.fromStatus ? [[r.studentId, r.fromStatus]] : []),
      [{ studentId: r.studentId, status: r.toStatus }],
      actor.id,
      "correction",
    );
  }
  const row = await prisma.attendanceCorrectionRequest.update({
    where: { id },
    data: {
      status: approve ? "approved" : "rejected",
      decidedById: actor.id,
      decisionNote: note?.trim() || null,
      decidedAt: new Date(),
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actor.id,
      action: approve ? "ATTENDANCE_CORRECTION_APPROVED" : "ATTENDANCE_CORRECTION_REFUSED",
      entityType: "AttendanceCorrectionRequest",
      entityId: id,
    },
  });
  const st = await prisma.student.findUnique({
    where: { id: r.studentId },
    select: { userId: true },
  });
  if (st)
    await prisma.notification.create({
      data: {
        userId: st.userId,
        channel: "in_app",
        title: approve ? "Attendance corrected" : "Attendance correction not approved",
        body: approve
          ? `Your record for ${r.sessionDate.toISOString().slice(0, 10)} is now ${r.toStatus.toLowerCase()}.`
          : note?.trim() || "Your request was not approved.",
        sentAt: new Date(),
      },
    });
  return row;
}
export async function listCorrections(filter: {
  status?: string;
  courseId?: string;
  studentId?: string;
}) {
  return prisma.attendanceCorrectionRequest.findMany({
    where: {
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.courseId ? { courseId: filter.courseId } : {}),
      ...(filter.studentId ? { studentId: filter.studentId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
