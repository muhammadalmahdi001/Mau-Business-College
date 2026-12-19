// A32 ATT024 — participation tracking: trainers log questions, discussion, lab work etc. with 1-5 points; summaries per student.
import { prisma } from "./prisma.js";
import { participationProblem, participationSummary } from "./attendance-ops-rules.js";
import { courseRoster } from "./enrolment-service-db.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function recordParticipation(
  input: {
    studentId: string;
    courseId: string;
    kind: string;
    points: number;
    note?: string | null;
    occurredAt?: Date;
  },
  actorId: string,
) {
  const bad = participationProblem(input);
  if (bad) fail(400, bad);
  const roster = await courseRoster(input.courseId, true);
  if (!roster) return fail(404, "Course not found.");
  if (!roster.rows.some((r) => r.studentId === input.studentId))
    fail(409, "That student is not on this course's class list.");
  return prisma.participationEvent.create({
    data: {
      studentId: input.studentId,
      courseId: input.courseId,
      kind: input.kind,
      points: input.points,
      note: input.note?.trim() || null,
      recordedById: actorId,
      occurredAt: input.occurredAt ?? new Date(),
    },
  });
}
export async function courseParticipation(courseId: string) {
  const events = await prisma.participationEvent.findMany({
    where: { courseId },
    select: { studentId: true, kind: true, points: true },
    take: 20_000,
  });
  const roster = await courseRoster(courseId, false);
  const names = new Map(
    (roster?.rows ?? []).map((r) => [r.studentId, `${r.studentNumber} ${r.fullName}`]),
  );
  return participationSummary(events).map((s) => ({
    ...s,
    name: names.get(s.studentId) ?? s.studentId,
  }));
}
export async function myParticipation(userId: string, courseId: string) {
  const st = await prisma.student.findUnique({ where: { userId }, select: { id: true } });
  if (!st) return { events: 0, points: 0, kinds: {} };
  const rows = await prisma.participationEvent.findMany({
    where: { studentId: st.id, courseId },
    select: { studentId: true, kind: true, points: true },
    take: 2000,
  });
  return participationSummary(rows)[0] ?? { events: 0, points: 0, kinds: {} };
}
