// A43 MOB009 — mobile calendar: one merged agenda of live classes, assignment deadlines and quiz windows for a date range, grouped by day, plus the same data as a subscribable ICS feed.
import { prisma } from "./prisma.js";
import { buildIcs, type IcsEvent } from "./a43-live-rules.js";
import { eventsFor } from "./live-class-calendar-integration-service.js";
import { myCourseIds } from "./a43-mob-core.js";
import type { Actor } from "./a43-kit.js";
export async function agenda(actor: Actor, from = new Date(), days = 14) {
  const to = new Date(from.getTime() + days * 86_400_000);
  const courses = await myCourseIds(actor);
  const [live, due, quizzes] = await Promise.all([
    eventsFor(actor.id, from, to),
    prisma.assignment.findMany({
      where: { courseId: { in: courses }, status: "PUBLISHED", dueAt: { gte: from, lte: to } },
      select: { id: true, title: true, dueAt: true },
      take: 200,
    }),
    prisma.assessment.findMany({
      where: { courseId: { in: courses }, closesAt: { gte: from, lte: to } },
      select: { id: true, title: true, closesAt: true },
      take: 200,
    }),
  ]);
  const items = [
    ...live
      .filter((e) => !e.cancelled)
      .map((e) => ({ kind: "live", id: e.uid, title: e.title, at: e.start, minutes: e.minutes })),
    ...due.map((d) => ({
      kind: "deadline",
      id: d.id,
      title: `Due: ${d.title}`,
      at: d.dueAt,
      minutes: 0,
    })),
    ...quizzes.map((q) => ({
      kind: "quiz",
      id: q.id,
      title: `Closes: ${q.title}`,
      at: q.closesAt!,
      minutes: 0,
    })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  const byDay: Record<string, typeof items> = {};
  for (const i of items) (byDay[i.at.toISOString().slice(0, 10)] ??= []).push(i);
  return {
    from,
    to,
    days: Object.entries(byDay).map(([date, list]) => ({ date, items: list })),
    count: items.length,
  };
}
export async function ics(actor: Actor, from = new Date(), days = 90) {
  const a = await agenda(actor, from, days);
  const ev: IcsEvent[] = a.days
    .flatMap((d) => d.items)
    .map((i) => ({
      uid: `${i.kind}-${i.id}`,
      title: i.title,
      start: i.at,
      minutes: i.minutes || 30,
      alarmMinutes: i.kind === "deadline" ? 1440 : 15,
    }));
  return buildIcs(ev, "MAU Business College agenda");
}
