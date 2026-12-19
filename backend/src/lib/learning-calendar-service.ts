// A34 CAL001 — the LMS learning calendar: one calendar per person that merges classes (master timetable), live classes, assignment and quiz deadlines, exams, consultations, study-plan blocks, personal and shared events and the academic calendar; shown in the viewer's own time zone with clashes marked. Consultation scheduling (CAL008) appears here for both the learner and the trainer.
import { prisma } from "./prisma.js";
import { localise, getCalendarPref, zoneNote } from "./timezone-display-service.js";
import { eventsBetween } from "./recurring-event-service.js";
import { quizDeadlines } from "./quiz-deadline-display-service.js";
import { liveClassEvents } from "./live-class-event-display-service.js";
import { loadStudentAgenda } from "./calendar-agenda-db.js";
import { occurrences } from "./calendar-agenda.js";
import { trainerAgenda } from "./trainer-calendar-service.js";
import { trainerOf } from "./a34-kit.js";

export type UnifiedEvent = {
  uid: string;
  kind: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
  courseTitle?: string | null;
  location?: string | null;
  detail?: string | null;
  source: string;
  cancelled?: boolean;
  moved?: boolean;
};
const KIND: Record<string, string> = {
  class: "class",
  live_class: "live_class",
  deadline: "assignment",
  exam: "exam",
  academic: "academic",
};
async function consultationEvents(
  userId: string,
  role: string,
  from: Date,
  to: Date,
): Promise<UnifiedEvent[]> {
  const slots =
    role === "TRAINER"
      ? await prisma.consultationSlot.findMany({
          where: { trainerUserId: userId, status: "booked", startsAt: { gte: from, lte: to } },
          take: 200,
        })
      : await (async () => {
          const b = await prisma.consultationBooking.findMany({
            where: { studentUserId: userId, status: "booked" },
            select: { slotId: true },
            take: 100,
          });
          return prisma.consultationSlot.findMany({
            where: { id: { in: b.map((x) => x.slotId) }, startsAt: { gte: from, lte: to } },
          });
        })();
  return slots.map((s) => ({
    uid: `consult-${s.id}`,
    kind: "consultation",
    title: role === "TRAINER" ? "Learner consultation" : "Consultation with my trainer",
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    allDay: false,
    location: s.location,
    detail: s.mode,
    source: "consultation",
  }));
}
export async function unifiedEvents(
  userId: string,
  role: string,
  from: Date,
  days: number,
): Promise<UnifiedEvent[]> {
  const to = new Date(from.getTime() + Math.min(120, Math.max(1, days)) * 86_400_000);
  const out: UnifiedEvent[] = [];
  if (role === "STUDENT") {
    const st = await prisma.student.findUnique({
      where: { userId },
      select: { id: true, userId: true },
    });
    if (st) {
      const quizzes = await quizDeadlines(userId, from);
      const quizIds = quizzes.quizzes.map((q) => q.assessmentId);
      for (const a of await loadStudentAgenda(st, days, from)) {
        if (a.kind === "live_class") continue;
        if (a.kind === "exam" && quizIds.some((id) => a.id.includes(id))) continue;
        out.push({
          uid: `agenda-${a.id}`,
          kind: KIND[a.kind] ?? a.kind,
          title: a.title,
          courseTitle: a.courseTitle,
          startsAt: a.startsAt,
          endsAt: a.endsAt ?? a.startsAt,
          allDay: a.allDay,
          detail: a.detail,
          source: "agenda",
        });
      }
      for (const q of quizzes.quizzes)
        if (q.closesAt && q.closesAt >= from && q.closesAt <= to)
          out.push({
            uid: `quiz-close-${q.assessmentId}`,
            kind: "quiz",
            title: `Quiz closes: ${q.title}`,
            courseTitle: q.course,
            startsAt: new Date(q.closesAt.getTime() - 15 * 60_000),
            endsAt: q.closesAt,
            allDay: false,
            detail: q.state,
            source: "quiz",
          });
      for (const p of await prisma.studyPlanItem.findMany({
        where: { studentUserId: userId, startsAt: { gte: from, lte: to } },
        take: 200,
      }))
        out.push({
          uid: `plan-${p.id}`,
          kind: "study",
          title: p.title,
          startsAt: p.startsAt,
          endsAt: p.endsAt,
          allDay: false,
          source: "study_plan",
        });
    }
    out.push(...(await liveClassEvents(userId, role, from, to)));
  } else if (role === "TRAINER") {
    const ag = await trainerAgenda(userId, from, days);
    for (const e of ag.events)
      out.push({
        uid: e.uid,
        kind: e.kind,
        title: e.title,
        startsAt: e.startsAt,
        endsAt: e.endsAt,
        allDay: false,
        location: e.location,
        detail: e.detail,
        source: "trainer",
      });
    const tid = await trainerOf(userId);
    if (tid) {
      const courses = await prisma.course.findMany({
        where: { OR: [{ trainerId: tid }, { coTrainers: { some: { trainerId: tid } } }] },
        select: { id: true, title: true },
        take: 100,
      });
      const entries = await prisma.timetableEntry.findMany({
        where: { courseId: { in: courses.map((c) => c.id) } },
      });
      const title = new Map(courses.map((c) => [c.id, c.title]));
      for (const e of entries)
        for (const o of occurrences({ ...e, id: e.id } as never, from, days))
          out.push({
            uid: `class-${e.id}-${o.start.getTime()}`,
            kind: "class",
            title: `Class: ${title.get(e.courseId) ?? ""}`,
            startsAt: o.start,
            endsAt: o.end,
            allDay: false,
            detail: e.mode,
            source: "timetable",
          });
    }
    out.push(
      ...(await consultationEvents(userId, role, from, to)).filter(
        (c) => !out.some((o) => o.uid === c.uid),
      ),
    );
    for (const a of await prisma.academicCalendarEvent.findMany({
      where: { endDate: { gte: from }, startDate: { lte: to } },
      take: 100,
    }))
      out.push({
        uid: `acad-${a.id}`,
        kind: "academic",
        title: a.title,
        startsAt: a.startDate,
        endsAt: a.endDate,
        allDay: true,
        detail: a.type,
        source: "academic",
      });
  }
  if (role === "STUDENT") out.push(...(await consultationEvents(userId, role, from, to)));
  for (const p of await eventsBetween(userId, from, to))
    out.push({
      uid: p.uid,
      kind: "personal",
      title: p.title,
      startsAt: p.startsAt,
      endsAt: p.endsAt,
      allDay: p.allDay,
      location: p.location,
      detail: p.detail,
      source: "personal",
      moved: p.moved,
    });
  const seen = new Set<string>();
  return out
    .filter((e) => (seen.has(e.uid) ? false : (seen.add(e.uid), true)))
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}
const timed = (e: UnifiedEvent) =>
  !e.allDay && !["academic", "assignment", "quiz"].includes(e.kind);
export async function calendarView(userId: string, role: string, from = new Date(), days = 30) {
  const pref = await getCalendarPref(userId);
  const events = await unifiedEvents(userId, role, from, days);
  const clashes: { a: string; b: string }[] = [];
  const t = events.filter(timed);
  for (let i = 0; i < t.length; i++)
    for (let j = i + 1; j < t.length && t[j].startsAt < t[i].endsAt; j++)
      clashes.push({ a: t[i].uid, b: t[j].uid });
  return {
    timezone: pref.timezone,
    weekStartsOn: pref.weekStartsOn,
    note: zoneNote(pref.timezone),
    total: events.length,
    clashes,
    events: localise(events, pref.timezone),
  };
}
