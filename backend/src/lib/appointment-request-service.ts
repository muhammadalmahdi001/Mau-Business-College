// A37 SUP031 — student appointment requests. A learner asks to meet a member of staff on a topic (academic advice, counselling, fees, records, exams, technical, careers), offering up to three
// weekday times (08:00–17:00, 2 hours to 30 days ahead). The request goes to the least-loaded person with the matching role, who offers or confirms a slot (max 3 hours), declines, or
// later marks it completed / no-show. The learner is notified at every step and can cancel; no more than three requests can wait at once.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import {
  APPT_TOPICS,
  apptMoveProblem,
  appointmentProblem,
  offerProblem,
  openRequestsProblem,
} from "./a37-sup-rules.js";
const WAITING = ["requested", "offered"];
export async function request(
  actor: { id: string; role: string },
  a: { topic: string; reason: string; options: Date[] },
  now = new Date(),
) {
  if (actor.role !== "STUDENT") return fail(403, "Only learners request appointments.");
  const bad =
    appointmentProblem(a, now) ??
    openRequestsProblem(
      await prisma.appointmentRequest.count({
        where: { studentUserId: actor.id, status: { in: WAITING } },
      }),
    );
  if (bad) return fail(400, bad);
  const staff = await prisma.user.findMany({
    where: { role: APPT_TOPICS[a.topic] as never, isActive: true },
    select: { id: true },
    take: 100,
  });
  let assignee: string | null = null,
    best = 1e9;
  for (const s of staff) {
    const n = await prisma.appointmentRequest.count({
      where: { assignedToId: s.id, status: { in: ["requested", "offered", "confirmed"] } },
    });
    if (n < best) {
      best = n;
      assignee = s.id;
    }
  }
  const row = await prisma.appointmentRequest.create({
    data: {
      studentUserId: actor.id,
      topic: a.topic,
      reason: a.reason.trim(),
      options: a.options.map((o) => o.toISOString()) as never,
      assignedToId: assignee,
    },
  });
  if (assignee)
    await notify(
      assignee,
      "New appointment request",
      `A learner asked for a ${a.topic.replace(/_/g, " ")} appointment.`,
    );
  await audit(actor.id, "APPOINTMENT_REQUESTED", "AppointmentRequest", row.id, { topic: a.topic });
  return {
    id: row.id,
    assigned: !!assignee,
    message: assignee
      ? "Your request has been sent. You will be notified when a time is confirmed."
      : "Your request is waiting for the next available member of staff.",
  };
}
async function move(
  id: string,
  to: string,
  data: Record<string, unknown>,
  by: string,
  now: Date,
  notifyTitle?: string,
) {
  const r =
    (await prisma.appointmentRequest.findUnique({ where: { id } })) ??
    fail(404, "Request not found.");
  const bad = apptMoveProblem(r.status, to);
  if (bad) return fail(409, bad);
  const row = await prisma.appointmentRequest.update({
    where: { id },
    data: { status: to, updatedAt: now, ...data },
  });
  if (notifyTitle)
    await notify(
      r.studentUserId,
      notifyTitle,
      `Your ${r.topic.replace(/_/g, " ")} appointment is now ${to}.`,
    );
  await audit(by, `APPOINTMENT_${to.toUpperCase()}`, "AppointmentRequest", id);
  return row;
}
const mineAsStaff = async (actor: { id: string; role: string }, id: string) => {
  const r =
    (await prisma.appointmentRequest.findUnique({ where: { id } })) ??
    fail(404, "Request not found.");
  if (r.assignedToId !== actor.id && !["SUPER_ADMIN", "REGISTRAR"].includes(actor.role))
    return fail(403, "This request is assigned to someone else.");
  return r;
};
export async function offer(
  actor: { id: string; role: string },
  id: string,
  o: { startsAt: Date; endsAt: Date; location: string; confirmNow?: boolean },
  now = new Date(),
) {
  await mineAsStaff(actor, id);
  const bad = offerProblem(o.startsAt, o.endsAt, now);
  if (bad) return fail(400, bad);
  return move(
    id,
    o.confirmNow ? "confirmed" : "offered",
    {
      startsAt: o.startsAt,
      endsAt: o.endsAt,
      location: o.location.slice(0, 120),
      assignedToId: actor.id,
    },
    actor.id,
    now,
    o.confirmNow ? "Appointment confirmed" : "A time was offered for your appointment",
  );
}
export async function respond(
  actor: { id: string },
  id: string,
  accept: boolean,
  now = new Date(),
) {
  const r =
    (await prisma.appointmentRequest.findFirst({ where: { id, studentUserId: actor.id } })) ??
    fail(404, "Request not found.");
  const row = await move(id, accept ? "confirmed" : "cancelled", {}, actor.id, now);
  if (r.assignedToId)
    await notify(
      r.assignedToId,
      accept ? "Appointment accepted" : "Appointment declined by the learner",
      `${r.topic.replace(/_/g, " ")}`,
    );
  return row;
}
export async function decline(
  actor: { id: string; role: string },
  id: string,
  note: string,
  now = new Date(),
) {
  await mineAsStaff(actor, id);
  if (note.trim().length < 5) return fail(400, "Tell the learner why, and suggest another route.");
  return move(
    id,
    "declined",
    { staffNote: note.trim() },
    actor.id,
    now,
    "Appointment request declined",
  );
}
export async function conclude(
  actor: { id: string; role: string },
  id: string,
  outcome: "completed" | "no_show",
  now = new Date(),
) {
  await mineAsStaff(actor, id);
  return move(id, outcome, {}, actor.id, now);
}
export async function cancel(actor: { id: string }, id: string, now = new Date()) {
  await prisma.appointmentRequest
    .findFirstOrThrow({ where: { id, studentUserId: actor.id } })
    .catch(() => fail(404, "Request not found."));
  return move(id, "cancelled", {}, actor.id, now);
}
export const mine = (actor: { id: string }) =>
  prisma.appointmentRequest.findMany({
    where: { studentUserId: actor.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
export const queue = (actor: { id: string; role: string }) =>
  prisma.appointmentRequest.findMany({
    where: {
      ...(["SUPER_ADMIN", "REGISTRAR"].includes(actor.role) ? {} : { assignedToId: actor.id }),
      status: { in: ["requested", "offered", "confirmed"] },
    },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
