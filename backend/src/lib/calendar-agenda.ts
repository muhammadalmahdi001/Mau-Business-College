// A14 (CAL002, CAL003, CAL005, CAL024) — one merged agenda for a student: class sessions, live classes, assignment
// deadlines, examinations and institution dates, with the same items feeding the calendar export.
// Gaps closed: the calendar export listed every course of the unit (other sections' timetables included) and left out
// deadlines, exams and live classes; its recurring events used a time-zone name with no definition (Outlook then shows the
// wrong hour); timetable entries accepted "25:99", an end before the start and any string. Pure, no database imports.

export const INSTITUTION_TZ = process.env.INSTITUTION_TZ ?? "Africa/Nairobi";

export type AgendaKind = "class" | "live_class" | "deadline" | "exam" | "academic";
export type AgendaItem = {
  id: string;
  kind: AgendaKind;
  title: string;
  courseTitle: string | null;
  startsAt: Date;
  endsAt: Date | null;
  allDay: boolean;
  detail: string | null;
  /** deadlines and exams: the student has already handed it in / sat it */
  done?: boolean;
};

// ---- wall-clock time in the institution's zone -> a real instant --------------------------------------------

function offsetMinutes(at: Date, tz: string): number {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(at);
  const n = (t: string) => Number(p.find((x) => x.type === t)?.value);
  return (
    (Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second")) -
      at.getTime()) /
    60_000
  );
}

/** 14:30 on 2026-10-21 in Africa/Nairobi -> the instant it is (11:30 UTC). */
export function zonedToUtc(
  y: number,
  m: number,
  d: number,
  hh: number,
  mm: number,
  tz = INSTITUTION_TZ,
): Date {
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  return new Date(guess - offsetMinutes(new Date(guess), tz) * 60_000);
}

/** The calendar date (y, m, d) and weekday of an instant as seen in the institution's zone. */
export function zonedParts(at: Date, tz = INSTITUTION_TZ) {
  const [y, m, d] = at.toLocaleDateString("en-CA", { timeZone: tz }).split("-").map(Number);
  return { y, m, d, dow: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

const HHMM = /^(\d{2}):(\d{2})$/;
export function parseHm(s: string): { h: number; m: number } | null {
  const x = HHMM.exec(s);
  if (!x) return null;
  const h = Number(x[1]),
    m = Number(x[2]);
  return h <= 23 && m <= 59 ? { h, m } : null;
}

/** Plain-language problem with a timetable entry, or null. */
export function timetableProblem(e: {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
}): string | null {
  if (!Number.isInteger(e.dayOfWeek) || e.dayOfWeek < 0 || e.dayOfWeek > 6)
    return "Choose a day of the week.";
  const a = parseHm(e.startTime),
    b = parseHm(e.endTime);
  if (!a || !b) return "Use 24-hour times such as 14:30.";
  if (b.h * 60 + b.m <= a.h * 60 + a.m) return "A session must end after it starts.";
  return null;
}

export type TimetableRow = {
  id: string;
  courseId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  mode: string;
};

/** Every occurrence of a weekly entry that starts between `from` and `from + days` (institution zone), oldest first. */
export function occurrences(
  e: TimetableRow,
  from: Date,
  days: number,
  tz = INSTITUTION_TZ,
): { start: Date; end: Date }[] {
  const a = parseHm(e.startTime),
    b = parseHm(e.endTime);
  if (!a || !b) return [];
  const to = from.getTime() + days * 86_400_000;
  const first = zonedParts(from, tz);
  const out: { start: Date; end: Date }[] = [];
  for (let i = 0; i <= days + 1; i++) {
    const day = new Date(Date.UTC(first.y, first.m - 1, first.d + i));
    if (day.getUTCDay() !== e.dayOfWeek) continue;
    const y = day.getUTCFullYear(),
      m = day.getUTCMonth() + 1,
      d = day.getUTCDate();
    const start = zonedToUtc(y, m, d, a.h, a.m, tz),
      end = zonedToUtc(y, m, d, b.h, b.m, tz);
    if (end.getTime() > from.getTime() && start.getTime() <= to) out.push({ start, end });
  }
  return out;
}

export type AgendaInput = {
  timetable: (TimetableRow & { courseTitle: string })[];
  assignments: {
    id: string;
    title: string;
    courseTitle: string;
    dueAt: Date;
    submitted: boolean;
  }[];
  exams: {
    assessmentId: string;
    title: string;
    courseTitle: string;
    startsAt: Date | null;
    endsAt: Date | null;
    status: string;
  }[];
  liveClasses: {
    id: string;
    title: string;
    courseTitle: string;
    scheduledAt: Date;
    durationMinutes: number;
    status: string;
  }[];
  academic: {
    id: string;
    title: string;
    startDate: Date;
    endDate: Date;
    type?: string | null;
    description?: string | null;
  }[];
};

export function buildAgenda(
  input: AgendaInput,
  now: Date,
  days = 30,
  tz = INSTITUTION_TZ,
): AgendaItem[] {
  const to = now.getTime() + days * 86_400_000;
  const items: AgendaItem[] = [];
  for (const t of input.timetable) {
    for (const o of occurrences(t, now, days, tz)) {
      items.push({
        id: `tt:${t.id}:${o.start.toISOString()}`,
        kind: "class",
        title: t.courseTitle,
        courseTitle: t.courseTitle,
        startsAt: o.start,
        endsAt: o.end,
        allDay: false,
        detail: t.mode === "recorded_release" ? "Recorded lesson released" : null,
      });
    }
  }
  for (const a of input.assignments) {
    if (a.dueAt.getTime() < now.getTime() - 86_400_000 || a.dueAt.getTime() > to) continue;
    items.push({
      id: `as:${a.id}`,
      kind: "deadline",
      title: `Due: ${a.title}`,
      courseTitle: a.courseTitle,
      startsAt: a.dueAt,
      endsAt: null,
      allDay: false,
      detail: a.submitted ? "Handed in" : null,
      done: a.submitted,
    });
  }
  for (const x of input.exams) {
    const start = x.startsAt ?? x.endsAt;
    if (!start || x.status === "closed" || (x.status === "done" && start.getTime() < now.getTime()))
      continue;
    if (start.getTime() > to) continue;
    items.push({
      id: `ex:${x.assessmentId}`,
      kind: "exam",
      title: x.title,
      courseTitle: x.courseTitle,
      startsAt: start,
      endsAt: x.startsAt ? x.endsAt : null,
      allDay: false,
      detail: x.status === "open" ? "Open now" : null,
      done: x.status === "done",
    });
  }
  for (const l of input.liveClasses) {
    if (l.status !== "SCHEDULED" && l.status !== "LIVE") continue;
    const end = new Date(l.scheduledAt.getTime() + l.durationMinutes * 60_000);
    if (end.getTime() < now.getTime() || l.scheduledAt.getTime() > to) continue;
    items.push({
      id: `lv:${l.id}`,
      kind: "live_class",
      title: l.title,
      courseTitle: l.courseTitle,
      startsAt: l.scheduledAt,
      endsAt: end,
      allDay: false,
      detail: l.status === "LIVE" ? "In progress" : "Online class",
    });
  }
  for (const e of input.academic) {
    if (e.endDate.getTime() < now.getTime() - 86_400_000 || e.startDate.getTime() > to) continue;
    items.push({
      id: `ac:${e.id}`,
      kind: "academic",
      title: e.title,
      courseTitle: null,
      startsAt: e.startDate,
      endsAt: e.endDate,
      allDay: true,
      detail: e.description ?? null,
    });
  }
  return items.sort(
    (a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.title.localeCompare(b.title),
  );
}

/** Groups agenda items by their calendar day in the institution's zone (all-day items are dated by their stored UTC date). */
export function groupByDay(
  items: AgendaItem[],
  tz = INSTITUTION_TZ,
): { date: string; items: AgendaItem[] }[] {
  const days = new Map<string, AgendaItem[]>();
  for (const i of items) {
    const key = i.allDay
      ? i.startsAt.toISOString().slice(0, 10)
      : i.startsAt.toLocaleDateString("en-CA", { timeZone: tz });
    days.set(key, [...(days.get(key) ?? []), i]);
  }
  return [...days.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, list]) => ({ date, items: list }));
}
