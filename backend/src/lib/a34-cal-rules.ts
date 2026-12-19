// A34 — pure rules for the calendar cluster (CAL001,004,006,008,010,011,012,013,015,016,020,025). No prisma import.
import { createHash, randomBytes } from "node:crypto";
import { zonedToUtc } from "./calendar-agenda.js";
const DAY = 86_400_000,
  MIN = 60_000;

// ================================================================= CAL016 time zones
export function validTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz.length > 0 && tz.length <= 60;
  } catch {
    return false;
  }
}
export function localParts(at: Date, tz: string) {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    weekday: "short",
  }).formatToParts(at);
  const n = (t: string) => Number(p.find((x) => x.type === t)?.value);
  const wd = p.find((x) => x.type === "weekday")!.value;
  return {
    y: n("year"),
    m: n("month"),
    d: n("day"),
    hh: n("hour"),
    mm: n("minute"),
    dow: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(wd),
  };
}
export function offsetMinutesAt(at: Date, tz: string): number {
  const l = localParts(at, tz);
  return Math.round(
    (Date.UTC(l.y, l.m - 1, l.d, l.hh, l.mm) - Math.floor(at.getTime() / MIN) * MIN) / MIN,
  );
}
const pad = (n: number) => String(n).padStart(2, "0");
/** How one instant reads for a viewer in their zone: local date/time, UTC offset and an ISO string carrying that offset. */
export function formatLocal(at: Date, tz: string) {
  const l = localParts(at, tz);
  const off = offsetMinutesAt(at, tz);
  const sign = off < 0 ? "-" : "+";
  const a = Math.abs(off);
  const offStr = `${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
  return {
    date: `${l.y}-${pad(l.m)}-${pad(l.d)}`,
    time: `${pad(l.hh)}:${pad(l.mm)}`,
    weekday: l.dow,
    timezone: tz,
    utcOffset: offStr,
    iso: `${l.y}-${pad(l.m)}-${pad(l.d)}T${pad(l.hh)}:${pad(l.mm)}:00${offStr}`,
  };
}
export const prefProblem = (p: { timezone?: string; weekStartsOn?: number }) =>
  p.timezone !== undefined && !validTimezone(p.timezone)
    ? "That time zone isn't recognised (use a name like Africa/Nairobi)."
    : p.weekStartsOn !== undefined && ![0, 1, 6].includes(p.weekStartsOn)
      ? "The week starts on Sunday (0), Monday (1) or Saturday (6)."
      : null;

// ================================================================= CAL011 recurring events
export const RECURRENCES = ["none", "daily", "weekly", "monthly"] as const;
export type EventLike = {
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
  timezone: string;
  recurrence: string;
  interval: number;
  until: Date | null;
  count: number | null;
};
export function eventProblem(
  i: EventLike & { title: string; attendees: string[]; now: Date },
): string | null {
  if (i.title.trim().length < 2 || i.title.length > 120)
    return "Name the event (2 to 120 characters).";
  if (!validTimezone(i.timezone)) return "That time zone isn't recognised.";
  if (!(i.endsAt > i.startsAt)) return "The event must end after it starts.";
  if (!i.allDay && i.endsAt.getTime() - i.startsAt.getTime() > DAY)
    return "A timed event can last at most 24 hours; use an all-day event for longer.";
  if (!(RECURRENCES as readonly string[]).includes(i.recurrence))
    return `Repeat is ${RECURRENCES.join(", ")}.`;
  if (!Number.isInteger(i.interval) || i.interval < 1 || i.interval > 12)
    return "Repeat every 1 to 12 days, weeks or months.";
  if (i.recurrence !== "none") {
    if (!i.until && !i.count)
      return "Say when a repeating event stops (an end date or a number of times).";
    if (i.until && i.until <= i.startsAt) return "The end date is before the event.";
    if (i.count !== null && (!Number.isInteger(i.count) || i.count < 1 || i.count > 200))
      return "Repeat 1 to 200 times.";
    if (i.until && i.until.getTime() - i.startsAt.getTime() > 400 * DAY)
      return "A repeating event can run for at most about a year.";
  }
  if (i.attendees.length > 20) return "At most 20 invitees.";
  if (new Set(i.attendees).size !== i.attendees.length) return "An invitee is listed twice.";
  return null;
}
export type Occurrence = { start: Date; end: Date; originalStart: Date; moved: boolean };
export type Exception = {
  occurrenceStart: Date;
  kind: string;
  newStartsAt: Date | null;
  newEndsAt: Date | null;
};
/** Occurrences inside [from, to). Repeats follow the event's own wall-clock time in its zone, so a 09:00 class stays 09:00 across daylight-saving changes. */
export function expandOccurrences(
  ev: EventLike,
  from: Date,
  to: Date,
  exceptions: Exception[] = [],
  cap = 500,
): Occurrence[] {
  const dur = ev.endsAt.getTime() - ev.startsAt.getTime();
  const exc = new Map(exceptions.map((e) => [e.occurrenceStart.getTime(), e]));
  const out: Occurrence[] = [];
  const push = (s: Date) => {
    const e = exc.get(s.getTime());
    if (e?.kind === "cancelled") return;
    const start = e?.kind === "moved" && e.newStartsAt ? e.newStartsAt : s;
    const end = e?.kind === "moved" && e.newEndsAt ? e.newEndsAt : new Date(start.getTime() + dur);
    if (end > from && start < to)
      out.push({ start, end, originalStart: s, moved: e?.kind === "moved" });
  };
  if (ev.recurrence === "none") {
    push(ev.startsAt);
    return out;
  }
  const base = localParts(ev.startsAt, ev.timezone);
  let produced = 0;
  for (let k = 0; k < 2000 && out.length < cap; k++) {
    let s: Date;
    if (ev.recurrence === "daily")
      s = zonedToUtc(base.y, base.m, base.d + k * ev.interval, base.hh, base.mm, ev.timezone);
    else if (ev.recurrence === "weekly")
      s = zonedToUtc(base.y, base.m, base.d + 7 * k * ev.interval, base.hh, base.mm, ev.timezone);
    else {
      const mIdx = base.m - 1 + k * ev.interval;
      const y = base.y + Math.floor(mIdx / 12),
        m = (mIdx % 12) + 1;
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      s = zonedToUtc(y, m, Math.min(base.d, last), base.hh, base.mm, ev.timezone);
    }
    if (ev.until && s > ev.until) break;
    produced++;
    if (ev.count !== null && produced > ev.count) break;
    if (s >= to) break;
    push(s);
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime());
}

// ================================================================= CAL012 cancellation, CAL013 rescheduling
export function cancelProblem(i: {
  status: string;
  ownerId: string;
  actorId: string;
  occurrenceStart: Date | null;
  recurrence: string;
  occurrences: Date[];
  alreadyCancelled: boolean;
  now: Date;
  reason: string | null;
}): string | null {
  if (i.status !== "active") return "That event is already cancelled.";
  if (i.ownerId !== i.actorId) return "Only the organiser can cancel an event.";
  if (i.occurrenceStart) {
    if (i.recurrence === "none") return "This event doesn't repeat; cancel the whole event.";
    if (!i.occurrences.some((o) => o.getTime() === i.occurrenceStart!.getTime()))
      return "That isn't one of the event's occurrences.";
    if (i.alreadyCancelled) return "That occurrence is already cancelled.";
    if (i.occurrenceStart.getTime() < i.now.getTime() - DAY)
      return "That occurrence is in the past.";
  }
  return null;
}
export function moveProblem(i: {
  status: string;
  ownerId: string;
  actorId: string;
  recurrence: string;
  occurrenceStart: Date | null;
  occurrences: Date[];
  newStartsAt: Date;
  newEndsAt: Date;
  now: Date;
  busy: { start: Date; end: Date }[];
}): string | null {
  if (i.status !== "active") return "A cancelled event can't be moved.";
  if (i.ownerId !== i.actorId) return "Only the organiser can reschedule an event.";
  if (!(i.newEndsAt > i.newStartsAt)) return "The new time must end after it starts.";
  if (i.newStartsAt.getTime() < i.now.getTime() - 5 * MIN) return "Choose a time in the future.";
  if (i.occurrenceStart) {
    if (i.recurrence === "none") return "This event doesn't repeat; move the whole event.";
    if (!i.occurrences.some((o) => o.getTime() === i.occurrenceStart!.getTime()))
      return "That isn't one of the event's occurrences.";
  }
  if (i.busy.some((b) => b.start < i.newEndsAt && i.newStartsAt < b.end))
    return "That clashes with something else on your calendar.";
  return null;
}

// ================================================================= CAL015 subscriptions
export const newFeedToken = () => randomBytes(24).toString("base64url");
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
export function feedProblem(i: {
  label: string | null;
  activeTokens: number;
  scope: string;
}): string | null {
  if (i.activeTokens >= 5) return "You already have five subscription links; revoke one first.";
  if (!["all", "deadlines", "classes"].includes(i.scope))
    return "Scope is all, deadlines or classes.";
  if ((i.label ?? "").length > 60) return "Keep the label under 60 characters.";
  return null;
}
export const tokenUsable = (t: { revokedAt: Date | null } | null) => !!t && !t.revokedAt;
export function scopeFilter<T extends { kind: string }>(events: T[], scope: string): T[] {
  return scope === "deadlines"
    ? events.filter((e) => ["assignment", "quiz", "exam"].includes(e.kind))
    : scope === "classes"
      ? events.filter((e) => ["class", "live_class", "consultation"].includes(e.kind))
      : events;
}

// ================================================================= CAL025 access permissions
export type ShareLevel = "busy" | "full";
export function shareProblem(i: {
  level: string;
  ownerId: string;
  viewerId: string;
  viewerExists: boolean;
  existing: boolean;
  expiresAt: Date | null;
  now: Date;
}): string | null {
  if (!["busy", "full"].includes(i.level)) return "Level is busy (times only) or full.";
  if (i.ownerId === i.viewerId) return "You can't share with yourself.";
  if (!i.viewerExists) return "That person wasn't found.";
  if (i.existing) return "You already share your calendar with that person; change or revoke it.";
  if (i.expiresAt && i.expiresAt <= i.now) return "The sharing must end in the future.";
  if (i.expiresAt && i.expiresAt.getTime() - i.now.getTime() > 366 * DAY)
    return "Share for at most a year at a time.";
  return null;
}
export const shareActive = (s: { revokedAt: Date | null; expiresAt: Date | null }, now: Date) =>
  !s.revokedAt && (!s.expiresAt || s.expiresAt > now);
export function redactFor(
  level: ShareLevel | "owner",
  e: { title: string; location?: string | null; detail?: string | null; [k: string]: unknown },
) {
  return level === "busy"
    ? { ...e, title: "Busy", location: null, detail: null, withheld: true }
    : e;
}
export function viewerAccess(i: {
  viewerId: string;
  viewerRole: string;
  ownerId: string;
  share: { level: string } | null;
}): ShareLevel | "owner" | null {
  if (i.viewerId === i.ownerId) return "owner";
  if (i.share) return i.share.level === "full" ? "full" : "busy";
  return null;
}

// ================================================================= CAL010 assessment event reminders, CAL004 quiz deadlines
export const REMINDER_OFFSETS = [1440, 60] as const;
export type AssessmentEvent = {
  assessmentId: string;
  title: string;
  kind: "opens" | "closes";
  at: Date;
  type: string;
};
export function assessmentEvents(
  a: {
    id: string;
    title: string;
    type: string;
    scheduledAt: Date | null;
    opensAt: Date | null;
    closesAt: Date | null;
  }[],
  now: Date,
): AssessmentEvent[] {
  const out: AssessmentEvent[] = [];
  for (const x of a) {
    const open = x.opensAt ?? x.scheduledAt;
    if (open && open > now)
      out.push({ assessmentId: x.id, title: x.title, kind: "opens", at: open, type: x.type });
    if (x.closesAt && x.closesAt > now)
      out.push({
        assessmentId: x.id,
        title: x.title,
        kind: "closes",
        at: x.closesAt,
        type: x.type,
      });
  }
  return out.sort((p, q) => p.at.getTime() - q.at.getTime());
}
/** Reminders now due: the event is within `offset` minutes but still ahead, and that reminder hasn't been created. */
export function dueEventReminders(
  events: AssessmentEvent[],
  now: Date,
  already: Set<string>,
  offsets: readonly number[] = REMINDER_OFFSETS,
) {
  const out: {
    assessmentId: string;
    title: string;
    kind: string;
    offsetMinutes: number;
    at: Date;
    type: string;
  }[] = [];
  for (const e of events)
    for (const off of offsets) {
      const key = `${e.assessmentId}:${e.kind}:${off}`;
      const lead = e.at.getTime() - now.getTime();
      const supersededByNearer = offsets.some(
        (o2) => o2 < off && already.has(`${e.assessmentId}:${e.kind}:${o2}`),
      );
      if (lead > 0 && lead <= off * MIN && !already.has(key) && !supersededByNearer)
        out.push({
          assessmentId: e.assessmentId,
          title: e.title,
          kind: e.kind,
          offsetMinutes: off,
          at: e.at,
          type: e.type,
        });
    }
  // when two offsets are due at once (a late sweep), keep only the nearest one
  const by = new Map<string, (typeof out)[number]>();
  for (const r of out) {
    const k = `${r.assessmentId}:${r.kind}`;
    const cur = by.get(k);
    if (!cur || r.offsetMinutes < cur.offsetMinutes) by.set(k, r);
  }
  return [...by.values()];
}
export function quizDeadlineState(i: {
  closesAt: Date | null;
  opensAt: Date | null;
  now: Date;
  attemptsUsed: number;
  maxAttempts: number | null;
  taken: boolean;
}): {
  state: "not_open" | "open" | "closing_soon" | "closed" | "completed" | "attempts_used";
  hoursLeft: number | null;
} {
  const hoursLeft = i.closesAt
    ? Math.max(0, Math.round(((i.closesAt.getTime() - i.now.getTime()) / 3_600_000) * 10) / 10)
    : null;
  if (i.opensAt && i.opensAt > i.now) return { state: "not_open", hoursLeft };
  if (i.maxAttempts && i.attemptsUsed >= i.maxAttempts)
    return { state: "attempts_used", hoursLeft };
  if (i.closesAt && i.closesAt <= i.now)
    return { state: i.taken ? "completed" : "closed", hoursLeft: 0 };
  if (i.taken && !i.maxAttempts) return { state: "completed", hoursLeft };
  return { state: hoursLeft !== null && hoursLeft <= 24 ? "closing_soon" : "open", hoursLeft };
}

// ================================================================= CAL020 master timetable
export type MasterEntry = {
  id: string;
  courseId: string;
  courseTitle: string;
  trainerUserId: string | null;
  trainerName: string | null;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  mode: string;
};
const toMin = (s: string) => {
  const [h, m] = s.split(":").map(Number);
  return h * 60 + m;
};
export function timetableClashes(entries: MasterEntry[]) {
  const out: { kind: "trainer"; trainerUserId: string; a: string; b: string; dayOfWeek: number }[] =
    [];
  const live = entries.filter((e) => e.mode === "live" && e.trainerUserId);
  for (let i = 0; i < live.length; i++)
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i],
        b = live[j];
      if (
        a.trainerUserId === b.trainerUserId &&
        a.dayOfWeek === b.dayOfWeek &&
        toMin(a.startTime) < toMin(b.endTime) &&
        toMin(b.startTime) < toMin(a.endTime)
      )
        out.push({
          kind: "trainer",
          trainerUserId: a.trainerUserId!,
          a: a.id,
          b: b.id,
          dayOfWeek: a.dayOfWeek,
        });
    }
  return out;
}
export function weeklyGrid(entries: MasterEntry[]) {
  const days = [1, 2, 3, 4, 5, 6, 0];
  return days.map((d) => ({
    dayOfWeek: d,
    entries: entries
      .filter((e) => e.dayOfWeek === d)
      .sort((a, b) => toMin(a.startTime) - toMin(b.startTime)),
  }));
}
export function busyBlocks(events: { start: Date; end: Date }[], from: Date, to: Date) {
  return events
    .filter((e) => e.end > from && e.start < to)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
}
