// A32 ATT008 — excused-absence requests: evidence, a different person decides; approval turns existing absences in the range into EXCUSED and covers future markings.
import { prisma } from "./prisma.js";
import { excuseCovers, excuseDecisionProblem, excuseProblem } from "./attendance-ops-rules.js";
import { sessionDay, statusOf } from "./attendance-rules.js";
import { logChanges } from "./attendance-change-log-service.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function requestExcuse(
  input: {
    studentId: string;
    courseId: string;
    fromDate: Date;
    toDate: Date;
    reasonCode: string;
    evidenceNote: string;
  },
  actorId: string,
) {
  const bad = excuseProblem(input);
  if (bad) fail(400, bad);
  if (!(await prisma.student.findUnique({ where: { id: input.studentId }, select: { id: true } })))
    fail(404, "Student not found.");
  const row = await prisma.absenceExcuse.create({
    data: {
      ...input,
      fromDate: sessionDay(input.fromDate),
      toDate: sessionDay(input.toDate),
      evidenceNote: input.evidenceNote.trim(),
      requestedById: actorId,
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ABSENCE_EXCUSE_REQUESTED",
      entityType: "AbsenceExcuse",
      entityId: row.id,
    },
  });
  return row;
}
export async function decideExcuse(
  id: string,
  approve: boolean,
  note: string | null,
  actorId: string,
) {
  const r = await prisma.absenceExcuse.findUnique({ where: { id } });
  if (!r) return fail(404, "Request not found.");
  const approver = await prisma.student.findUnique({
    where: { userId: actorId },
    select: { id: true },
  });
  const bad = excuseDecisionProblem(
    r,
    approver?.id ?? null,
    actorId,
    r.requestedById,
    approve,
    note,
  );
  if (bad) fail(409, bad);
  let converted = 0;
  if (approve) {
    const recs = await prisma.attendanceRecord.findMany({
      where: {
        studentId: r.studentId,
        courseId: r.courseId,
        sessionDate: { gte: r.fromDate, lte: r.toDate },
      },
      select: { id: true, sessionDate: true, status: true, present: true },
    });
    for (const rec of recs.filter((x) => statusOf(x) === "ABSENT")) {
      await prisma.attendanceRecord.update({
        where: { id: rec.id },
        data: {
          status: "EXCUSED",
          present: false,
          note: `Excused (${r.reasonCode.replace("_", " ")})`,
        },
      });
      await logChanges(
        r.courseId,
        rec.sessionDate,
        new Map([[r.studentId, "ABSENT"]]),
        [{ studentId: r.studentId, status: "EXCUSED" }],
        actorId,
        "excuse",
      );
      converted++;
    }
  }
  const row = await prisma.absenceExcuse.update({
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
      action: approve ? "ABSENCE_EXCUSE_APPROVED" : "ABSENCE_EXCUSE_REFUSED",
      entityType: "AbsenceExcuse",
      entityId: id,
      metadata: { converted },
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
        title: approve ? "Absence excused" : "Absence excuse not approved",
        body: approve
          ? `${converted} absence(s) are now recorded as excused.`
          : note?.trim() || "Your request was not approved.",
        sentAt: new Date(),
      },
    });
  return { ...row, converted };
}
/** Students (of these ids) with an approved excuse covering the day — markAttendance turns their ABSENT into EXCUSED. */
export async function excusedOn(
  courseId: string,
  day: Date,
  studentIds: string[],
): Promise<Set<string>> {
  if (studentIds.length === 0) return new Set();
  const rows = await prisma.absenceExcuse.findMany({
    where: {
      courseId,
      studentId: { in: studentIds },
      status: "approved",
      fromDate: { lte: day },
      toDate: { gte: day },
    },
    select: { studentId: true, fromDate: true, toDate: true, status: true },
  });
  return new Set(rows.filter((x) => excuseCovers(x, day)).map((x) => x.studentId));
}
export async function listExcuses(filter: {
  status?: string;
  courseId?: string;
  studentId?: string;
}) {
  return prisma.absenceExcuse.findMany({
    where: {
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.courseId ? { courseId: filter.courseId } : {}),
      ...(filter.studentId ? { studentId: filter.studentId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
