// A32 ATT021 — a class day can be tagged as a practical, workplace visit, field trip or lecture, so reports and records show what kind of session it was.
import { prisma } from "./prisma.js";
import { sessionTagProblem } from "./attendance-ops-rules.js";
import { sessionDay } from "./attendance-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function tagSession(
  input: {
    courseId: string;
    sessionDate: Date;
    kind: string;
    assessmentId?: string | null;
    title?: string | null;
  },
  actorId: string,
) {
  const bad = sessionTagProblem(input);
  if (bad) fail(400, bad);
  if (!(await prisma.course.findUnique({ where: { id: input.courseId }, select: { id: true } })))
    fail(404, "Course not found.");
  const day = sessionDay(input.sessionDate);
  const row = await prisma.attendanceSessionTag.upsert({
    where: {
      courseId_sessionDate_kind: { courseId: input.courseId, sessionDate: day, kind: input.kind },
    },
    create: {
      courseId: input.courseId,
      sessionDate: day,
      kind: input.kind,
      assessmentId: input.assessmentId ?? null,
      title: input.title?.trim() || null,
      createdById: actorId,
    },
    update: { title: input.title?.trim() || null, assessmentId: input.assessmentId ?? null },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ATTENDANCE_SESSION_TAGGED",
      entityType: "Course",
      entityId: input.courseId,
      metadata: { kind: input.kind, day: day.toISOString().slice(0, 10) },
    },
  });
  return row;
}
export async function listTags(courseId: string, kind?: string) {
  return prisma.attendanceSessionTag.findMany({
    where: { courseId, ...(kind ? { kind } : {}) },
    orderBy: { sessionDate: "desc" },
    take: 200,
  });
}
/** Attendance split by session kind for a course: how often each student attended practicals versus lectures. */
export async function kindBreakdown(courseId: string) {
  const tags = await prisma.attendanceSessionTag.findMany({
    where: { courseId },
    select: { sessionDate: true, kind: true },
    take: 500,
  });
  const recs = await prisma.attendanceRecord.findMany({
    where: { courseId },
    select: { studentId: true, sessionDate: true, status: true, present: true },
    take: 20_000,
  });
  const kinds = new Map<string, string[]>();
  for (const t of tags)
    kinds.set(t.sessionDate.toISOString().slice(0, 10), [
      ...(kinds.get(t.sessionDate.toISOString().slice(0, 10)) ?? []),
      t.kind,
    ]);
  const out: Record<string, { sessions: Set<string>; attended: number; counted: number }> = {};
  for (const r of recs)
    for (const k of kinds.get(r.sessionDate.toISOString().slice(0, 10)) ?? ["lecture"]) {
      const o = (out[k] ??= { sessions: new Set(), attended: 0, counted: 0 });
      o.sessions.add(r.sessionDate.toISOString().slice(0, 10));
      const s = (r.status ?? (r.present ? "PRESENT" : "ABSENT")).toUpperCase();
      if (s === "PRESENT" || s === "LATE") {
        o.attended++;
        o.counted++;
      } else if (s === "ABSENT") o.counted++;
    }
  return Object.entries(out).map(([kind, v]) => ({
    kind,
    sessions: v.sessions.size,
    percent: v.counted ? Math.round((v.attended / v.counted) * 100) : null,
  }));
}
