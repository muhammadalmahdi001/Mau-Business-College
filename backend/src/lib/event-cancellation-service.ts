// A34 CAL012 — event cancellation handling: the organiser cancels a whole event or a single occurrence of a repeating one, with a reason; invitees are notified and the occurrence disappears from every calendar (it is kept as an exception, not deleted).
import { prisma } from "./prisma.js";
import { cancelProblem, expandOccurrences } from "./a34-cal-rules.js";
import { asLike } from "./recurring-event-service.js";
import { audit, fail, notify } from "./a34-kit.js";

export async function cancelEvent(
  actorId: string,
  eventId: string,
  input: { occurrenceStart?: Date | null; reason?: string | null },
) {
  const e = await prisma.personalCalendarEvent.findUnique({ where: { id: eventId } });
  if (!e) return fail(404, "Event not found.");
  const now = new Date();
  const occ = expandOccurrences(
    asLike(e),
    new Date(now.getTime() - 86_400_000),
    new Date(now.getTime() + 400 * 86_400_000),
  ).map((o) => o.originalStart);
  const already = input.occurrenceStart
    ? !!(await prisma.calendarEventException.findUnique({
        where: { eventId_occurrenceStart: { eventId, occurrenceStart: input.occurrenceStart } },
      }))
    : false;
  const bad = cancelProblem({
    status: e.status,
    ownerId: e.ownerUserId,
    actorId,
    occurrenceStart: input.occurrenceStart ?? null,
    recurrence: e.recurrence,
    occurrences: [
      ...occ,
      ...(input.occurrenceStart ? [input.occurrenceStart].filter(() => already) : []),
    ],
    alreadyCancelled: already,
    now,
    reason: input.reason ?? null,
  });
  if (bad) fail(409, bad);
  const att = e.attendeeUserIds as string[];
  if (input.occurrenceStart)
    await prisma.calendarEventException.create({
      data: {
        eventId,
        occurrenceStart: input.occurrenceStart,
        kind: "cancelled",
        reason: input.reason?.trim() || null,
        createdById: actorId,
      },
    });
  else
    await prisma.personalCalendarEvent.update({
      where: { id: eventId },
      data: { status: "cancelled", updatedAt: now },
    });
  for (const a of att)
    await notify(
      a,
      `Cancelled: ${e.title}`,
      `${input.occurrenceStart ? `The ${input.occurrenceStart.toISOString().slice(0, 10)} occurrence` : "The event"} was cancelled${input.reason ? `: ${input.reason.trim()}` : "."}`,
    );
  await audit(actorId, "CALENDAR_EVENT_CANCELLED", "PersonalCalendarEvent", eventId, {
    occurrence: input.occurrenceStart ?? null,
    reason: input.reason ?? null,
  });
  return {
    cancelled: true,
    scope: input.occurrenceStart ? "occurrence" : "event",
    notified: att.length,
  };
}
export async function cancellationHistory(userId: string) {
  const mine = await prisma.personalCalendarEvent.findMany({
    where: { ownerUserId: userId },
    select: { id: true, title: true, status: true, updatedAt: true },
    take: 500,
  });
  const ex = await prisma.calendarEventException.findMany({
    where: { eventId: { in: mine.map((m) => m.id) }, kind: "cancelled" },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return { events: mine.filter((m) => m.status === "cancelled"), occurrences: ex };
}
