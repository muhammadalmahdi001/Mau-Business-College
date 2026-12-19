// A34 CAL011 — recurring events: a user's own events that repeat daily, weekly or monthly (every 1–12), ending by date or count, at the same wall-clock time in their own zone through daylight-saving changes; invitees are notified and see the event on their calendar.
import { prisma } from "./prisma.js";
import { eventProblem, expandOccurrences, type EventLike } from "./a34-cal-rules.js";
import { audit, fail, notify } from "./a34-kit.js";
import { getCalendarPref } from "./timezone-display-service.js";

type Input = {
  title: string;
  startsAt: Date;
  endsAt: Date;
  allDay?: boolean;
  timezone?: string;
  recurrence?: string;
  interval?: number;
  until?: Date | null;
  count?: number | null;
  attendeeUserIds?: string[];
  location?: string | null;
  notes?: string | null;
};
export const asLike = (e: {
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
  timezone: string;
  recurrence: string;
  interval: number;
  until: Date | null;
  count: number | null;
}): EventLike => e;
export async function createEvent(ownerUserId: string, i: Input) {
  const tz = i.timezone ?? (await getCalendarPref(ownerUserId)).timezone;
  const attendees = [...new Set(i.attendeeUserIds ?? [])].filter((a) => a !== ownerUserId);
  const bad = eventProblem({
    title: i.title,
    startsAt: i.startsAt,
    endsAt: i.endsAt,
    allDay: !!i.allDay,
    timezone: tz,
    recurrence: i.recurrence ?? "none",
    interval: i.interval ?? 1,
    until: i.until ?? null,
    count: i.count ?? null,
    attendees,
    now: new Date(),
  });
  if (bad) fail(400, bad);
  if (
    attendees.length &&
    (await prisma.user.count({ where: { id: { in: attendees } } })) !== attendees.length
  )
    fail(404, "One of the invitees wasn't found.");
  const row = await prisma.personalCalendarEvent.create({
    data: {
      ownerUserId,
      title: i.title.trim(),
      startsAt: i.startsAt,
      endsAt: i.endsAt,
      allDay: !!i.allDay,
      timezone: tz,
      recurrence: i.recurrence ?? "none",
      interval: i.interval ?? 1,
      until: i.until ?? null,
      count: i.count ?? null,
      attendeeUserIds: attendees as unknown as object,
      location: i.location?.trim() || null,
      notes: i.notes?.trim() || null,
    },
  });
  for (const a of attendees)
    await notify(
      a,
      `Invitation: ${row.title}`,
      `${row.recurrence === "none" ? "One-off event" : `Repeats ${row.recurrence}`} from ${row.startsAt.toISOString().slice(0, 16).replace("T", " ")} UTC`,
    );
  await audit(ownerUserId, "CALENDAR_EVENT_CREATED", "PersonalCalendarEvent", row.id, {
    recurrence: row.recurrence,
    invitees: attendees.length,
  });
  return row;
}
export async function updateSeries(
  ownerUserId: string,
  id: string,
  patch: Partial<Pick<Input, "title" | "location" | "notes" | "until" | "count" | "interval">>,
) {
  const e = await prisma.personalCalendarEvent.findUnique({ where: { id } });
  if (!e || e.ownerUserId !== ownerUserId) return fail(404, "Event not found.");
  if (e.status !== "active") fail(409, "That event is cancelled.");
  const next = {
    title: patch.title ?? e.title,
    until: patch.until === undefined ? e.until : patch.until,
    count: patch.count === undefined ? e.count : patch.count,
    interval: patch.interval ?? e.interval,
  };
  const bad = eventProblem({
    ...asLike(e),
    ...next,
    attendees: e.attendeeUserIds as string[],
    now: new Date(),
  });
  if (bad) fail(400, bad);
  const row = await prisma.personalCalendarEvent.update({
    where: { id },
    data: {
      title: next.title.trim(),
      until: next.until,
      count: next.count,
      interval: next.interval,
      ...(patch.location !== undefined ? { location: patch.location?.trim() || null } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes?.trim() || null } : {}),
      updatedAt: new Date(),
    },
  });
  for (const a of e.attendeeUserIds as string[])
    await notify(a, `Event updated: ${row.title}`, "The organiser changed this event.");
  return row;
}
/** Expanded occurrences (exceptions applied) of the events a user owns or is invited to. */
export async function eventsBetween(userId: string, from: Date, to: Date) {
  const rows = await prisma.personalCalendarEvent
    .findMany({
      where: {
        status: "active",
        OR: [{ ownerUserId: userId }, { attendeeUserIds: { array_contains: userId } }],
      } as never,
      take: 500,
    })
    .catch(async () =>
      (
        await prisma.personalCalendarEvent.findMany({ where: { status: "active" }, take: 2000 })
      ).filter((e) => e.ownerUserId === userId || (e.attendeeUserIds as string[]).includes(userId)),
    );
  const exc = await prisma.calendarEventException.findMany({
    where: { eventId: { in: rows.map((r) => r.id) } },
  });
  const out = [];
  for (const e of rows)
    for (const o of expandOccurrences(
      asLike(e),
      from,
      to,
      exc.filter((x) => x.eventId === e.id),
    ))
      out.push({
        uid: `personal-${e.id}-${o.originalStart.getTime()}`,
        eventId: e.id,
        kind: "personal" as const,
        title: e.title,
        startsAt: o.start,
        endsAt: o.end,
        allDay: e.allDay,
        location: e.location,
        detail: e.notes,
        organiserUserId: e.ownerUserId,
        repeats: e.recurrence !== "none",
        moved: o.moved,
        originalStart: o.originalStart,
      });
  return out.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}
export const myEvents = (userId: string) =>
  prisma.personalCalendarEvent.findMany({
    where: { ownerUserId: userId, status: "active" },
    orderBy: { startsAt: "asc" },
    take: 200,
  });
