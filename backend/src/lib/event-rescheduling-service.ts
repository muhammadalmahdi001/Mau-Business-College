// A34 CAL013 — event rescheduling: move a whole event (its repeats shift with it) or a single occurrence to a new time, refusing clashes with the organiser's own calendar; invitees are told the old and new time.
import { prisma } from "./prisma.js";
import { expandOccurrences, moveProblem } from "./a34-cal-rules.js";
import { asLike, eventsBetween } from "./recurring-event-service.js";
import { audit, fail, notify } from "./a34-kit.js";

export async function rescheduleEvent(
  actorId: string,
  eventId: string,
  input: { occurrenceStart?: Date | null; newStartsAt: Date; newEndsAt: Date },
) {
  const e = await prisma.personalCalendarEvent.findUnique({ where: { id: eventId } });
  if (!e) return fail(404, "Event not found.");
  const now = new Date();
  const occ = expandOccurrences(
    asLike(e),
    new Date(now.getTime() - 86_400_000),
    new Date(now.getTime() + 400 * 86_400_000),
  ).map((o) => o.originalStart);
  const around = await eventsBetween(
    actorId,
    new Date(input.newStartsAt.getTime() - 86_400_000),
    new Date(input.newEndsAt.getTime() + 86_400_000),
  );
  const busy = around
    .filter(
      (x) =>
        x.eventId !== eventId ||
        (input.occurrenceStart && x.originalStart.getTime() !== input.occurrenceStart.getTime()),
    )
    .map((x) => ({ start: x.startsAt, end: x.endsAt }));
  const bad = moveProblem({
    status: e.status,
    ownerId: e.ownerUserId,
    actorId,
    recurrence: e.recurrence,
    occurrenceStart: input.occurrenceStart ?? null,
    occurrences: occ,
    newStartsAt: input.newStartsAt,
    newEndsAt: input.newEndsAt,
    now,
    busy,
  });
  if (bad) fail(409, bad);
  if (input.occurrenceStart)
    await prisma.calendarEventException.upsert({
      where: { eventId_occurrenceStart: { eventId, occurrenceStart: input.occurrenceStart } },
      create: {
        eventId,
        occurrenceStart: input.occurrenceStart,
        kind: "moved",
        newStartsAt: input.newStartsAt,
        newEndsAt: input.newEndsAt,
        createdById: actorId,
      },
      update: { kind: "moved", newStartsAt: input.newStartsAt, newEndsAt: input.newEndsAt },
    });
  else {
    const shift = input.newStartsAt.getTime() - e.startsAt.getTime();
    await prisma.personalCalendarEvent.update({
      where: { id: eventId },
      data: {
        startsAt: input.newStartsAt,
        endsAt: input.newEndsAt,
        ...(e.until ? { until: new Date(e.until.getTime() + shift) } : {}),
        updatedAt: now,
      },
    });
    await prisma.calendarEventException.deleteMany({ where: { eventId } });
  }
  const att = e.attendeeUserIds as string[];
  for (const a of att)
    await notify(
      a,
      `Rescheduled: ${e.title}`,
      `Now ${input.newStartsAt.toISOString().slice(0, 16).replace("T", " ")} UTC (was ${(input.occurrenceStart ?? e.startsAt).toISOString().slice(0, 16).replace("T", " ")} UTC).`,
    );
  await audit(actorId, "CALENDAR_EVENT_RESCHEDULED", "PersonalCalendarEvent", eventId, {
    occurrence: input.occurrenceStart ?? null,
    to: input.newStartsAt,
  });
  return {
    rescheduled: true,
    scope: input.occurrenceStart ? "occurrence" : "event",
    notified: att.length,
  };
}
