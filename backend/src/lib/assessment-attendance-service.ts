// A32 ATT022 — attendance for an assessment sitting, taken from who actually opened the paper (late if they started after the grace period); never overwrites a record already taken that day.
import { prisma } from "./prisma.js";
import { attendanceFromExam } from "./attendance-ops-rules.js";
import { LATE_GRACE_MINUTES, sessionDay } from "./attendance-rules.js";
import { courseRoster } from "./enrolment-service-db.js";
import { logChanges } from "./attendance-change-log-service.js";
import { tagSession } from "./attendance-session-tag-service.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function syncFromAssessment(assessmentId: string, actorId: string) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { courseId: true, scheduledAt: true, title: true },
  });
  if (!a) return fail(404, "Assessment not found.");
  const when = a.scheduledAt ?? new Date();
  if (when.getTime() > Date.now()) fail(409, "The sitting has not happened yet.");
  const roster = await courseRoster(a.courseId, true);
  if (!roster) return fail(404, "Course not found.");
  const students = await prisma.student.findMany({
    where: { id: { in: roster.rows.map((r) => r.studentId) } },
    select: { id: true, userId: true },
  });
  const sessions = await prisma.examSession.findMany({
    where: { assessmentId },
    select: { studentUserId: true, startedAt: true },
    take: 5000,
  });
  const plan = attendanceFromExam(
    students.map((s) => ({ studentId: s.id, userId: s.userId })),
    sessions,
    a.scheduledAt,
    LATE_GRACE_MINUTES,
  );
  const day = sessionDay(when);
  const existing = new Set(
    (
      await prisma.attendanceRecord.findMany({
        where: { courseId: a.courseId, sessionDate: day },
        select: { studentId: true },
      })
    ).map((r) => r.studentId),
  );
  let created = 0;
  for (const p of plan.filter((x) => !existing.has(x.studentId))) {
    await prisma.attendanceRecord.create({
      data: {
        studentId: p.studentId,
        courseId: a.courseId,
        sessionDate: day,
        status: p.status,
        present: p.status !== "ABSENT",
        minutesLate: p.minutesLate,
        note: `Assessment: ${a.title}`.slice(0, 500),
        recordedById: actorId,
      },
    });
    await logChanges(
      a.courseId,
      day,
      new Map(),
      [{ studentId: p.studentId, status: p.status }],
      actorId,
      "assessment",
    );
    created++;
  }
  await tagSession(
    { courseId: a.courseId, sessionDate: day, kind: "assessment", assessmentId, title: a.title },
    actorId,
  );
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ATTENDANCE_FROM_ASSESSMENT",
      entityType: "Assessment",
      entityId: assessmentId,
      metadata: { created, skippedExisting: plan.length - created },
    },
  });
  return {
    created,
    skippedExisting: plan.length - created,
    absent: plan.filter((p) => p.status === "ABSENT" && !existing.has(p.studentId)).length,
  };
}
