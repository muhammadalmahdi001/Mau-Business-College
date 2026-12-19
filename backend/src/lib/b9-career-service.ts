// B9 — career desk: events + RSVP + attendance (CAR-004), placement outcomes with verification (CAR-009), small-cell-safe statistics (CAR-011).
import { prisma } from "./prisma.js";
import { audit, fail, notify, personMap, type Actor } from "./b9-common.js";

const OFFICE = [
  "CAREER_OFFICER",
  "COUNSELLOR",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "ADMIN",
  "SUPER_ADMIN",
];
const EVENT_KINDS = ["fair", "workshop", "employer_visit", "talk"];
const OUTCOMES = ["employed", "self_employed", "further_study", "seeking", "other"];
export const MIN_CELL = 5;
const office = (a: Actor) => {
  if (!OFFICE.includes(a.role)) fail(403, "Only the career office can do that.");
};

export async function createEvent(
  actor: Actor,
  i: {
    title: string;
    kind: string;
    venue: string;
    startsAt: string;
    capacity?: number | null;
    description?: string;
  },
) {
  office(actor);
  if (!EVENT_KINDS.includes(i.kind)) fail(400, "Choose the kind of event.");
  if (i.title.trim().length < 3 || i.venue.trim().length < 2)
    fail(400, "Give the event a title and a venue.");
  const at = new Date(i.startsAt);
  if (Number.isNaN(at.getTime()) || at.getTime() < Date.now())
    fail(400, "The event must start in the future.");
  if (i.capacity != null && (!Number.isInteger(i.capacity) || i.capacity < 1))
    fail(400, "Capacity must be a whole number of at least 1.");
  const e = await prisma.b9CareerEvent.create({
    data: {
      title: i.title.trim(),
      kind: i.kind,
      venue: i.venue.trim(),
      startsAt: at,
      capacity: i.capacity ?? null,
      description: i.description ?? "",
      createdById: actor.id,
    },
  });
  await audit(actor, "B9_CAREER_EVENT", e.id);
  return e.id;
}

export async function listEvents(actor: Actor) {
  const events = await prisma.b9CareerEvent.findMany({ orderBy: { startsAt: "desc" }, take: 100 });
  const rsvps = await prisma.b9CareerRsvp.findMany({
    where: { eventId: { in: events.map((e) => e.id) } },
  });
  const isOffice = OFFICE.includes(actor.role);
  return events.map((e) => {
    const rs = rsvps.filter((r) => r.eventId === e.id);
    return {
      id: e.id,
      title: e.title,
      kind: e.kind,
      venue: e.venue,
      startsAt: e.startsAt.toISOString(),
      capacity: e.capacity,
      description: e.description,
      status: e.status,
      going: rs.length,
      attended: rs.filter((r) => r.attended).length,
      full: e.capacity != null && rs.length >= e.capacity,
      iAmGoing: rs.some((r) => r.userId === actor.id),
      iAttended: rs.some((r) => r.userId === actor.id && r.attended),
      canManage: isOffice,
    };
  });
}

export async function rsvp(actor: Actor, eventId: string) {
  if (!["STUDENT", "ALUMNUS"].includes(actor.role))
    fail(403, "Only students and alumni can book a place.");
  const e = await prisma.b9CareerEvent.findUnique({ where: { id: eventId } });
  if (!e) fail(404, "Event not found.");
  if (e.status !== "open") fail(409, "This event is no longer open for booking.");
  if (e.startsAt.getTime() < Date.now()) fail(409, "This event has already started.");
  if (
    await prisma.b9CareerRsvp.findUnique({
      where: { eventId_userId: { eventId, userId: actor.id } },
    })
  )
    fail(409, "You already have a place.");
  const n = await prisma.b9CareerRsvp.count({ where: { eventId } });
  if (e.capacity != null && n >= e.capacity) fail(409, "The event is full.");
  await prisma.b9CareerRsvp.create({ data: { eventId, userId: actor.id } });
  return { ok: true };
}

export async function cancelRsvp(actor: Actor, eventId: string) {
  const r = await prisma.b9CareerRsvp.findUnique({
    where: { eventId_userId: { eventId, userId: actor.id } },
  });
  if (!r) fail(404, "You have no booking for this event.");
  if (r.attended) fail(409, "Attendance is already recorded.");
  await prisma.b9CareerRsvp.delete({ where: { id: r.id } });
  return { ok: true };
}

export async function roster(actor: Actor, eventId: string) {
  office(actor);
  const rs = await prisma.b9CareerRsvp.findMany({
    where: { eventId },
    orderBy: { createdAt: "asc" },
  });
  const names = await personMap(rs.map((r) => r.userId));
  return rs.map((r) => ({
    userId: r.userId,
    name: names.get(r.userId)?.name ?? "Unknown user",
    role: names.get(r.userId)?.role ?? "",
    attended: r.attended,
  }));
}

export async function markAttendance(actor: Actor, eventId: string, attendedIds: string[]) {
  office(actor);
  const e = await prisma.b9CareerEvent.findUnique({ where: { id: eventId } });
  if (!e) fail(404, "Event not found.");
  if (e.startsAt.getTime() > Date.now())
    fail(409, "Attendance can only be recorded once the event has started.");
  if (e.status === "cancelled") fail(409, "This event was cancelled.");
  const rs = await prisma.b9CareerRsvp.findMany({ where: { eventId } });
  const set = new Set(attendedIds);
  const stray = attendedIds.filter((id) => !rs.some((r) => r.userId === id));
  if (stray.length) fail(400, "Some people ticked were never booked on this event.");
  for (const r of rs)
    await prisma.b9CareerRsvp.update({
      where: { id: r.id },
      data: { attended: set.has(r.userId) },
    });
  await prisma.b9CareerEvent.update({ where: { id: eventId }, data: { status: "held" } });
  await audit(actor, "B9_ATTENDANCE", eventId, { attended: set.size, booked: rs.length });
  return { attended: set.size, booked: rs.length };
}

export async function cancelEvent(actor: Actor, eventId: string) {
  office(actor);
  const e = await prisma.b9CareerEvent.findUnique({ where: { id: eventId } });
  if (!e) fail(404, "Event not found.");
  if (e.status !== "open") fail(409, "Only an open event can be cancelled.");
  await prisma.b9CareerEvent.update({ where: { id: eventId }, data: { status: "cancelled" } });
  const rs = await prisma.b9CareerRsvp.findMany({ where: { eventId } });
  await notify(
    rs.map((r) => r.userId),
    `Cancelled: ${e.title}`,
    "This career event will not take place.",
  );
  return { ok: true };
}

// ---- placement outcomes
export async function recordOutcome(
  actor: Actor,
  i: {
    personId: string;
    outcome: string;
    employer?: string;
    jobTitle?: string;
    startedOn?: string | null;
  },
) {
  const own = i.personId === actor.id;
  if (!own && !OFFICE.includes(actor.role)) fail(403, "You can only report your own outcome.");
  if (own && !["STUDENT", "ALUMNUS"].includes(actor.role) && !OFFICE.includes(actor.role))
    fail(403, "Not available to your role.");
  if (!OUTCOMES.includes(i.outcome)) fail(400, "Choose an outcome.");
  if (
    ["employed", "self_employed"].includes(i.outcome) &&
    (!i.employer || i.employer.trim().length < 2)
  )
    fail(400, "Name the employer or business.");
  const p = (await personMap([i.personId])).get(i.personId);
  if (!p || !["STUDENT", "ALUMNUS"].includes(p.role))
    fail(404, "Outcomes can be recorded for students and alumni only.");
  let started: Date | null = null;
  if (i.startedOn) {
    started = new Date(i.startedOn);
    if (Number.isNaN(started.getTime()) || started.getTime() > Date.now() + 90 * 86_400_000)
      fail(400, "The start date is not valid.");
  }
  const row = await prisma.b9PlacementOutcome.create({
    data: {
      personId: i.personId,
      outcome: i.outcome,
      employer: i.employer?.trim() || null,
      jobTitle: i.jobTitle?.trim() || null,
      startedOn: started,
      recordedById: actor.id,
    },
  });
  await audit(actor, "B9_OUTCOME", row.id, { outcome: i.outcome });
  return row.id;
}

export async function listOutcomes(actor: Actor, f: { verified?: string }) {
  const isOffice = OFFICE.includes(actor.role);
  const where: Record<string, unknown> = isOffice ? {} : { personId: actor.id };
  if (f.verified === "yes") where.verified = true;
  if (f.verified === "no") where.verified = false;
  const rows = await prisma.b9PlacementOutcome.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const names = await personMap(rows.flatMap((r) => [r.personId, r.verifiedById]));
  return rows.map((r) => ({
    id: r.id,
    person: names.get(r.personId)?.name ?? "Unknown user",
    outcome: r.outcome,
    employer: r.employer,
    jobTitle: r.jobTitle,
    startedOn: r.startedOn?.toISOString() ?? null,
    verified: r.verified,
    verifiedBy: r.verifiedById ? (names.get(r.verifiedById)?.name ?? "Unknown user") : "",
    canVerify: isOffice && !r.verified && r.recordedById !== actor.id && r.personId !== actor.id,
  }));
}

export async function verifyOutcome(actor: Actor, id: string) {
  office(actor);
  const r = await prisma.b9PlacementOutcome.findUnique({ where: { id } });
  if (!r) fail(404, "Outcome not found.");
  if (r.verified) fail(409, "Already verified.");
  if (r.recordedById === actor.id || r.personId === actor.id)
    fail(403, "Someone other than the person who entered it must verify it.");
  await prisma.b9PlacementOutcome.update({
    where: { id },
    data: { verified: true, verifiedById: actor.id },
  });
  await notify(
    [r.personId],
    "Your outcome was verified",
    "The career office confirmed your reported outcome.",
  );
  await audit(actor, "B9_OUTCOME_VERIFIED", id);
  return { ok: true };
}

/** Statistics over verified outcomes only; any group smaller than MIN_CELL is hidden, and the total is hidden if it would let a hidden cell be recovered. */
export async function statistics(actor: Actor) {
  office(actor);
  const rows = await prisma.b9PlacementOutcome.findMany({ where: { verified: true } });
  const latest = new Map<string, string>();
  for (const r of rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()))
    latest.set(r.personId, r.outcome);
  const counts = new Map<string, number>();
  for (const o of latest.values()) counts.set(o, (counts.get(o) ?? 0) + 1);
  const total = latest.size;
  const cells = OUTCOMES.map((o) => {
    const n = counts.get(o) ?? 0;
    return {
      outcome: o,
      count: n >= MIN_CELL ? n : null,
      share: n >= MIN_CELL && total ? Math.round((n / total) * 100) : null,
      suppressed: n > 0 && n < MIN_CELL,
    };
  });
  const hidden = cells.filter((c) => c.suppressed).length;
  const unverified = await prisma.b9PlacementOutcome.count({ where: { verified: false } });
  return {
    minimumGroup: MIN_CELL,
    people: total >= MIN_CELL ? total : null,
    cells,
    suppressedGroups: hidden,
    unverifiedWaiting: unverified,
    note: `Groups with fewer than ${MIN_CELL} people are hidden so nobody can be identified.`,
  };
}
