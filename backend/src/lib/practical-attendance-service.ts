// A33 CBA030 — practical assessment attendance: the assessor records present / late / absent / excused from 30 minutes before the start; absences are told to the candidate and counted.
import { prisma } from "./prisma.js";
import { attendanceProblem } from "./a33-cba-rules.js";
import { audit, fail, notify, userIdOfStudent } from "./a33-kit.js";

export async function recordPracticalAttendance(
  sessionId: string,
  studentId: string,
  state: string,
  actor: { id: string; role: string },
) {
  const s = await prisma.practicalSession.findUnique({ where: { id: sessionId } });
  if (!s) return fail(404, "Session not found.");
  if (s.assessorId !== actor.id && !["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"].includes(actor.role))
    fail(403, "Only the session's assessor can record attendance.");
  const row = await prisma.practicalAttendance.findUnique({
    where: { sessionId_studentId: { sessionId, studentId } },
  });
  const bad = attendanceProblem({
    state,
    sessionStart: s.startsAt,
    now: new Date(),
    booked: !!row && row.status !== "cancelled",
  });
  if (bad) fail(409, bad);
  const updated = await prisma.practicalAttendance.update({
    where: { id: row!.id },
    data: {
      status: state,
      checkedInAt: state === "present" || state === "late" ? new Date() : null,
      recordedById: actor.id,
    },
  });
  if (state === "absent") {
    const uid = await userIdOfStudent(studentId);
    if (uid)
      await notify(
        uid,
        "Missed practical assessment",
        "You were recorded absent. Contact your trainer within 5 days if you had a valid reason.",
      );
  }
  await audit(actor.id, "PRACTICAL_ATTENDANCE_RECORDED", "PracticalAttendance", updated.id, {
    state,
  });
  return updated;
}
export const sessionRegister = (sessionId: string) =>
  prisma.practicalAttendance.findMany({ where: { sessionId }, orderBy: { createdAt: "asc" } });
export async function absenceCount(studentId: string) {
  return prisma.practicalAttendance.count({ where: { studentId, status: "absent" } });
}
