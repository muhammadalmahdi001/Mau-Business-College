// A33 ATT019 — a student disputes a record or a rejected correction; a different person upholds or dismisses; upholding rewrites the record with history.
import { prisma } from "./prisma.js";
import { disputeDecisionProblem, disputeProblem } from "./a33-registry-rules.js";
import { audit, fail, notify, userIdOfStudent } from "./a33-kit.js";
import { sessionDay } from "./attendance-rules.js";
import { logChanges } from "./attendance-change-log-service.js";
import { canTeachCourse } from "./course-access.js";

export async function raiseDispute(
  input: {
    studentId: string;
    courseId: string;
    sessionDate: Date;
    reason: string;
    correctionRequestId?: string | null;
  },
  actorId: string,
) {
  const day = sessionDay(input.sessionDate);
  const [rec, open] = await Promise.all([
    prisma.attendanceRecord.findUnique({
      where: {
        studentId_courseId_sessionDate: {
          studentId: input.studentId,
          courseId: input.courseId,
          sessionDate: day,
        },
      },
      select: { id: true },
    }),
    prisma.attendanceDispute.findFirst({
      where: {
        studentId: input.studentId,
        courseId: input.courseId,
        sessionDate: day,
        status: { in: ["open", "under_review"] },
      },
      select: { id: true },
    }),
  ]);
  const bad = disputeProblem(
    { reason: input.reason, sessionDate: day, hasRecord: !!rec, openForSession: !!open },
    new Date(),
  );
  if (bad) fail(400, bad);
  const row = await prisma.attendanceDispute.create({
    data: {
      studentId: input.studentId,
      courseId: input.courseId,
      sessionDate: day,
      correctionRequestId: input.correctionRequestId ?? null,
      reason: input.reason.trim(),
      raisedById: actorId,
    },
  });
  await audit(actorId, "ATTENDANCE_DISPUTE_RAISED", "AttendanceDispute", row.id);
  return row;
}
export async function takeForReview(id: string, reviewerId: string) {
  const d = await prisma.attendanceDispute.findUnique({ where: { id } });
  if (!d) return fail(404, "Dispute not found.");
  if (d.status !== "open") fail(409, "Only an open dispute can be taken for review.");
  if (d.raisedById === reviewerId) fail(409, "You cannot review a dispute you raised.");
  return prisma.attendanceDispute.update({
    where: { id },
    data: { status: "under_review", reviewerId },
  });
}
export async function decideDispute(
  id: string,
  outcome: "upheld" | "dismissed",
  toStatus: string | null,
  note: string | null,
  actor: { id: string; role: string },
) {
  const d = await prisma.attendanceDispute.findUnique({ where: { id } });
  if (!d) return fail(404, "Dispute not found.");
  const bad = disputeDecisionProblem(d, actor.id, outcome, note);
  if (bad) fail(409, bad);
  if (
    !["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"].includes(actor.role) &&
    !(await canTeachCourse(actor, d.courseId))
  )
    fail(403, "Only a trainer of this course or the registry can decide this.");
  if (outcome === "upheld") {
    if (!toStatus || !["PRESENT", "ABSENT", "LATE", "EXCUSED"].includes(toStatus))
      fail(400, "Say what the record should become.");
    const prev = await prisma.attendanceRecord.findUnique({
      where: {
        studentId_courseId_sessionDate: {
          studentId: d.studentId,
          courseId: d.courseId,
          sessionDate: d.sessionDate,
        },
      },
      select: { status: true },
    });
    await prisma.attendanceRecord.update({
      where: {
        studentId_courseId_sessionDate: {
          studentId: d.studentId,
          courseId: d.courseId,
          sessionDate: d.sessionDate,
        },
      },
      data: {
        status: toStatus!,
        present: toStatus === "PRESENT" || toStatus === "LATE",
        recordedById: actor.id,
        note: `Dispute upheld: ${note}`.slice(0, 500),
      },
    });
    await logChanges(
      d.courseId,
      d.sessionDate,
      new Map(prev ? [[d.studentId, prev.status]] : []),
      [{ studentId: d.studentId, status: toStatus! }],
      actor.id,
      "dispute",
    );
  }
  const row = await prisma.attendanceDispute.update({
    where: { id },
    data: {
      status: outcome,
      reviewerId: actor.id,
      decisionNote: note!.trim(),
      decidedAt: new Date(),
    },
  });
  await audit(
    actor.id,
    outcome === "upheld" ? "ATTENDANCE_DISPUTE_UPHELD" : "ATTENDANCE_DISPUTE_DISMISSED",
    "AttendanceDispute",
    id,
  );
  const uid = await userIdOfStudent(d.studentId);
  if (uid)
    await notify(
      uid,
      outcome === "upheld" ? "Attendance dispute upheld" : "Attendance dispute dismissed",
      note!.trim(),
    );
  return row;
}
export const listDisputes = (f: { status?: string; courseId?: string; studentId?: string }) =>
  prisma.attendanceDispute.findMany({
    where: {
      ...(f.status ? { status: f.status } : {}),
      ...(f.courseId ? { courseId: f.courseId } : {}),
      ...(f.studentId ? { studentId: f.studentId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
