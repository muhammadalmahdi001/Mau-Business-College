// A32 ATT020 — attendance privacy: who may see whose attendance (rule in attendance-ops-rules), and a log of every staff view or export.
import { prisma } from "./prisma.js";
import { attendanceViewAllowed } from "./attendance-ops-rules.js";
import { canTeachCourse } from "./course-access.js";

export async function logView(
  user: { id: string; role: string },
  courseId: string,
  kind: string,
  studentId?: string | null,
) {
  try {
    await prisma.attendanceViewLog.create({
      data: { userId: user.id, courseId, studentId: studentId ?? null, kind },
    });
  } catch (err) {
    console.error("Attendance view log failed", err);
  }
}
/** May this person see this student's attendance in this course? Own record always; trainers only on courses they teach; oversight staff institution-wide; nobody else. */
export async function mayView(
  user: { id: string; role: string },
  courseId: string,
  studentId: string | null,
): Promise<boolean> {
  const subject = studentId
    ? await prisma.student.findUnique({ where: { id: studentId }, select: { userId: true } })
    : null;
  const teaches = ["TRAINER", "PROGRAMME_COORDINATOR"].includes(user.role)
    ? await canTeachCourse(user, courseId)
    : false;
  return attendanceViewAllowed(
    { role: user.role, userId: user.id, teachesCourse: teaches },
    subject,
  ).allowed;
}
export async function viewLog(filter: { courseId?: string; userId?: string; days?: number }) {
  const since = new Date(Date.now() - Math.max(1, Math.min(filter.days ?? 30, 365)) * 86_400_000);
  const rows = await prisma.attendanceViewLog.findMany({
    where: {
      createdAt: { gte: since },
      ...(filter.courseId ? { courseId: filter.courseId } : {}),
      ...(filter.userId ? { userId: filter.userId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.userId))] } },
    select: { id: true, email: true },
  });
  const m = new Map(users.map((u) => [u.id, u.email]));
  return rows.map((r) => ({ ...r, email: m.get(r.userId) ?? "" }));
}
