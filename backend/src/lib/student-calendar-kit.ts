// A40 CAL — shared mechanics for the calendar services: a learner's full agenda = the A14 agenda plus their own study / revision sessions.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { loadStudentAgenda } from "./calendar-agenda-db.js";
import type { CalItem } from "./a40-cal-rules.js";
export const learnerOf = async (userId: string) =>
  (await prisma.student.findUnique({ where: { userId }, select: { id: true, userId: true } })) ??
  fail(403, "The calendar is for enrolled learners.");
export const studyItems = async (userId: string, from: Date, to: Date): Promise<CalItem[]> =>
  (
    await prisma.studyEvent.findMany({
      where: { userId, startsAt: { gte: from, lte: to } },
      orderBy: { startsAt: "asc" },
      take: 300,
    })
  ).map((e) => ({
    id: `se:${e.id}`,
    kind: e.kind,
    title: e.title,
    courseTitle: null,
    startsAt: e.startsAt,
    endsAt: e.endsAt,
    allDay: false,
    detail: e.note,
  }));
export async function fullAgenda(userId: string, days = 30, now = new Date()): Promise<CalItem[]> {
  const st = await learnerOf(userId),
    base = await loadStudentAgenda(st, days, now),
    mine = await studyItems(
      userId,
      new Date(now.getTime() - 86_400_000),
      new Date(now.getTime() + days * 86_400_000),
    );
  return [...base, ...mine].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}
export const spanOf = (i: CalItem) => ({
  startsAt: i.startsAt,
  endsAt: i.endsAt ?? new Date(i.startsAt.getTime() + 1),
  title: i.title,
});
