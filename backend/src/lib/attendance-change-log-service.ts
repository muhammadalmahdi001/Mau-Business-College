// A32 ATT010 — every change to an attendance status (marking, correction, excuse, import, exam sync) is recorded with who, when and from-to.
import { prisma } from "./prisma.js";
import { changeEntries } from "./attendance-ops-rules.js";

export async function logChanges(
  courseId: string,
  sessionDate: Date,
  before: Map<string, string>,
  after: { studentId: string; status: string }[],
  changedById: string,
  source: string,
) {
  const entries = changeEntries(before, after);
  if (entries.length === 0) return 0;
  try {
    await prisma.attendanceChangeLog.createMany({
      data: entries.map((e) => ({
        studentId: e.studentId,
        courseId,
        sessionDate,
        fromStatus: e.fromStatus,
        toStatus: e.toStatus,
        changedById,
        source,
      })),
    });
  } catch (err) {
    console.error("Attendance change log failed", err);
    return 0;
  }
  return entries.length;
}
export async function history(filter: {
  courseId?: string;
  studentId?: string;
  from?: Date;
  to?: Date;
}) {
  const rows = await prisma.attendanceChangeLog.findMany({
    where: {
      ...(filter.courseId ? { courseId: filter.courseId } : {}),
      ...(filter.studentId ? { studentId: filter.studentId } : {}),
      ...(filter.from || filter.to
        ? {
            sessionDate: {
              ...(filter.from ? { gte: filter.from } : {}),
              ...(filter.to ? { lte: filter.to } : {}),
            },
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.changedById))] } },
    select: { id: true, email: true },
  });
  const m = new Map(users.map((u) => [u.id, u.email]));
  return rows.map((r) => ({ ...r, changedByEmail: m.get(r.changedById) ?? "" }));
}
