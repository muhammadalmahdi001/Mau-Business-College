// A34 STU014 — live-class calendar: the live classes of the learner's courses with join windows ("opens 10 minutes before"), status, a "next class" shortcut and an .ics feed.
import { prisma } from "./prisma.js";
import { calendarIcs, type CalEvent } from "./a34-trn-rules.js";
import { myCourses } from "./a34-kit.js";

export const JOIN_OPENS_MIN = 10;
export function joinState(
  s: {
    scheduledAt: Date;
    durationMinutes: number;
    status: string;
    startedAt: Date | null;
    endedAt: Date | null;
  },
  now: Date,
): "ended" | "cancelled" | "live" | "joinable" | "upcoming" {
  if (s.status === "CANCELLED") return "cancelled";
  if (s.endedAt || s.status === "ENDED") return "ended";
  if (s.startedAt) return "live";
  const opens = s.scheduledAt.getTime() - JOIN_OPENS_MIN * 60_000,
    closes = s.scheduledAt.getTime() + s.durationMinutes * 60_000;
  if (now.getTime() >= opens && now.getTime() <= closes) return "joinable";
  return now.getTime() > closes ? "ended" : "upcoming";
}
export async function liveClassCalendar(userId: string, from = new Date(), days = 30) {
  const to = new Date(from.getTime() + Math.min(120, Math.max(1, days)) * 86_400_000);
  const { courses } = await myCourses(userId);
  const title = new Map(courses.map((c) => [c.courseId, c.title]));
  const rows = await prisma.liveClassSession.findMany({
    where: {
      courseId: { in: courses.map((c) => c.courseId) },
      scheduledAt: { gte: new Date(from.getTime() - 3 * 3_600_000), lte: to },
    },
    orderBy: { scheduledAt: "asc" },
    select: {
      id: true,
      title: true,
      courseId: true,
      scheduledAt: true,
      durationMinutes: true,
      status: true,
      startedAt: true,
      endedAt: true,
    },
    take: 300,
  });
  const classes = rows.map((r) => ({
    id: r.id,
    title: r.title,
    course: title.get(r.courseId) ?? "",
    courseId: r.courseId,
    scheduledAt: r.scheduledAt,
    endsAt: new Date(r.scheduledAt.getTime() + r.durationMinutes * 60_000),
    state: joinState(r, from),
  }));
  return {
    from,
    to,
    next:
      classes.find((c) => c.state === "joinable" || c.state === "live" || c.state === "upcoming") ??
      null,
    classes,
  };
}
export async function liveClassIcs(userId: string) {
  const c = await liveClassCalendar(userId, new Date(), 120);
  const ev: CalEvent[] = c.classes
    .filter((x) => x.state !== "cancelled" && x.state !== "ended")
    .map((x) => ({
      uid: `live-${x.id}`,
      kind: "live_class" as const,
      title: `${x.title} (${x.course})`,
      startsAt: x.scheduledAt,
      endsAt: x.endsAt,
    }));
  return calendarIcs(ev, new Date(), "Live classes");
}
