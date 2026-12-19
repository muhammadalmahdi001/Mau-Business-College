// A34 TRN040 — trainer calendar: one agenda merging the trainer's exam sittings, practical sessions they assess, booked consultations, live classes and cover periods; shows clashes and exports an .ics file.
import { prisma } from "./prisma.js";
import { calendarIcs, mergeCalendar, type CalEvent } from "./a34-trn-rules.js";
import { trainerOf } from "./a34-kit.js";
import { listAssignedClasses } from "./assigned-class-listing-service.js";

export async function trainerAgenda(userId: string, from = new Date(), days = 30) {
  const to = new Date(from.getTime() + Math.min(120, Math.max(1, days)) * 86_400_000);
  const tid = await trainerOf(userId);
  const classes = await listAssignedClasses(userId, from);
  const courseIds = [...classes.running, ...classes.upcoming]
    .filter((c) => c.role !== "GUEST")
    .map((c) => c.courseId);
  const [exams, practicals, slots, live] = await Promise.all([
    prisma.assessment.findMany({
      where: { courseId: { in: courseIds }, isDraft: false, scheduledAt: { gte: from, lte: to } },
      select: {
        id: true,
        title: true,
        durationMinutes: true,
        scheduledAt: true,
        course: { select: { title: true } },
      },
      take: 300,
    }),
    prisma.practicalSession.findMany({
      where: { assessorId: userId, startsAt: { gte: from, lte: to }, status: { not: "cancelled" } },
      take: 300,
    }),
    prisma.consultationSlot.findMany({
      where: { trainerUserId: userId, status: "booked", startsAt: { gte: from, lte: to } },
      take: 300,
    }),
    prisma.liveClassSession.findMany({
      where: { courseId: { in: courseIds }, scheduledAt: { gte: from, lte: to } },
      select: {
        id: true,
        title: true,
        scheduledAt: true,
        durationMinutes: true,
        course: { select: { title: true } },
      },
      take: 300,
    }),
  ]);
  void tid;
  const mins = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);
  const groups: CalEvent[][] = [
    exams
      .filter((e) => e.scheduledAt)
      .map((e) => ({
        uid: `exam-${e.id}`,
        kind: "exam" as const,
        title: `${e.title} (${e.course.title})`,
        startsAt: e.scheduledAt!,
        endsAt: mins(e.scheduledAt!, e.durationMinutes ?? 60),
      })),
    practicals.map((p) => ({
      uid: `practical-${p.id}`,
      kind: "practical" as const,
      title: "Practical assessment session",
      startsAt: p.startsAt,
      endsAt: p.endsAt,
      location: p.venue,
    })),
    slots.map((s) => ({
      uid: `consult-${s.id}`,
      kind: "consultation" as const,
      title: "Learner consultation",
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      location: s.location,
    })),
    live.map((l) => ({
      uid: `live-${l.id}`,
      kind: "live_class" as const,
      title: `${l.title} (${l.course.title})`,
      startsAt: l.scheduledAt,
      endsAt: mins(l.scheduledAt, l.durationMinutes),
    })),
  ];
  const covers = await prisma.trainerHandover.findMany({
    where: { toUserId: userId, status: "scheduled", endsAt: { gt: from }, startsAt: { lt: to } },
    take: 50,
  });
  groups.push(
    covers.map((c) => ({
      uid: `cover-${c.id}`,
      kind: "handover" as const,
      title: "Covering a course",
      startsAt: c.startsAt,
      endsAt: c.endsAt,
      detail: c.note.slice(0, 200),
    })),
  );
  return { from, to, ...mergeCalendar(groups) };
}
export async function trainerIcs(userId: string, days = 60) {
  const a = await trainerAgenda(userId, new Date(), days);
  return calendarIcs(a.events, new Date(), "Trainer calendar");
}
