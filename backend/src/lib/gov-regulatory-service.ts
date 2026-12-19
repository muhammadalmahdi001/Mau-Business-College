// B3 DIR-016 — regulatory deadlines with owners, evidence, recurrence and escalation to the Principal.
import { prisma } from "./prisma.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import {
  bandFor,
  closeProblem,
  createProblem,
  daysLeft,
  nextDueDate,
  RECURRENCE,
  REGULATORS,
  shouldEscalate,
} from "./gov-regulatory-rules.js";

const EXEC = ["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"];
const gate = (a: Actor, write = false) =>
  assertBusinessRecordAccess(a, "governance_registers", { write });
export const options = () => ({ recurrence: RECURRENCE, regulators: REGULATORS });

export async function create(
  actor: Actor,
  i: {
    regulator: string;
    obligation: string;
    dueDate: string;
    recurrence: string;
    ownerId: string;
  },
) {
  await gate(actor, true);
  const due = new Date(i.dueDate);
  const bad = createProblem({
    regulator: i.regulator,
    obligation: i.obligation,
    due,
    recurrence: i.recurrence,
  });
  if (bad) fail(400, bad);
  if (
    !(await prisma.user.findFirst({
      where: { id: i.ownerId, isActive: true },
      select: { id: true },
    }))
  )
    fail(404, "The owner was not found.");
  const row = await prisma.govRegulatoryObligation.create({
    data: {
      regulator: i.regulator.trim(),
      obligation: i.obligation.trim(),
      dueDate: due,
      recurrence: i.recurrence,
      ownerId: i.ownerId,
      createdById: actor.id,
      events: { create: { action: "created", actorId: actor.id } },
    },
  });
  await notify(
    [i.ownerId],
    "A regulatory deadline is yours",
    `${row.regulator}: ${row.obligation}, due ${due.toISOString().slice(0, 10)}.`,
  );
  await audit(actor, "REGULATORY_CREATED", "GovRegulatoryObligation", row.id);
  return { id: row.id };
}

export async function calendar(actor: Actor, status = "open") {
  await gate(actor);
  const now = new Date();
  const rows = await prisma.govRegulatoryObligation.findMany({
    where: status === "all" ? {} : { status },
    orderBy: { dueDate: "asc" },
    take: 300,
  });
  const who = await people(rows.map((r) => r.ownerId));
  const shaped = rows.map((r) => ({
    id: r.id,
    regulator: r.regulator,
    obligation: r.obligation,
    dueDate: r.dueDate.toISOString(),
    daysLeft: daysLeft(r.dueDate, now),
    band: bandFor(r.status, r.dueDate, now),
    recurrence: r.recurrence,
    owner: nameOf(who, r.ownerId),
    status: r.status,
    evidenceNote: r.evidenceNote,
    evidenceUrl: r.evidenceUrl,
    completedAt: r.completedAt?.toISOString() ?? null,
  }));
  const open = shaped.filter((s) => s.status === "open");
  return {
    counts: {
      overdue: open.filter((s) => s.band === "overdue").length,
      thisWeek: open.filter((s) => s.band === "this_week").length,
      thisMonth: open.filter((s) => s.band === "this_month").length,
      later: open.filter((s) => s.band === "later").length,
    },
    rows: shaped,
  };
}

export async function mine(actor: Actor) {
  const now = new Date();
  const rows = await prisma.govRegulatoryObligation.findMany({
    where: { ownerId: actor.id, status: "open" },
    orderBy: { dueDate: "asc" },
  });
  return rows.map((r) => ({
    id: r.id,
    regulator: r.regulator,
    obligation: r.obligation,
    dueDate: r.dueDate.toISOString(),
    daysLeft: daysLeft(r.dueDate, now),
    band: bandFor(r.status, r.dueDate, now),
  }));
}

export async function close(
  actor: Actor,
  id: string,
  i: { to: string; note: string; evidenceUrl?: string | null },
) {
  const o = await prisma.govRegulatoryObligation.findUnique({ where: { id } });
  if (!o) fail(404, "Obligation not found.");
  if (o.ownerId !== actor.id && !EXEC.includes(actor.role))
    fail(403, "Only the owner or the Principal can close this.");
  const bad = closeProblem({
    status: o.status,
    to: i.to,
    note: i.note,
    evidenceUrl: i.evidenceUrl,
  });
  if (bad) fail(400, bad);
  const now = new Date();
  const follow = i.to === "submitted" ? nextDueDate(o.dueDate, o.recurrence) : null;
  const nextId = await prisma.$transaction(async (tx) => {
    let created: string | null = null;
    if (follow) {
      const next = await tx.govRegulatoryObligation.create({
        data: {
          regulator: o.regulator,
          obligation: o.obligation,
          dueDate: follow,
          recurrence: o.recurrence,
          ownerId: o.ownerId,
          createdById: actor.id,
          events: {
            create: { action: "created", note: "Repeats the previous filing.", actorId: actor.id },
          },
        },
      });
      created = next.id;
    }
    await tx.govRegulatoryObligation.update({
      where: { id },
      data: {
        status: i.to,
        evidenceNote: i.note.trim() || null,
        evidenceUrl: i.evidenceUrl?.trim() || null,
        completedAt: now,
        nextOfObligationId: created,
        events: { create: { action: i.to, note: i.note.trim() || null, actorId: actor.id } },
      },
    });
    return created;
  });
  await audit(
    actor,
    i.to === "submitted" ? "REGULATORY_SUBMITTED" : "REGULATORY_WAIVED",
    "GovRegulatoryObligation",
    id,
  );
  return { ok: true, nextCreated: !!nextId };
}

export async function reassign(actor: Actor, id: string, ownerId: string) {
  await gate(actor, true);
  const o = await prisma.govRegulatoryObligation.findUnique({ where: { id } });
  if (!o) fail(404, "Obligation not found.");
  if (o.status !== "open") fail(409, "This obligation is closed.");
  if (
    !(await prisma.user.findFirst({ where: { id: ownerId, isActive: true }, select: { id: true } }))
  )
    fail(404, "The new owner was not found.");
  await prisma.govRegulatoryObligation.update({
    where: { id },
    data: { ownerId, events: { create: { action: "owner_changed", actorId: actor.id } } },
  });
  await notify([ownerId], "A regulatory deadline is now yours", `${o.regulator}: ${o.obligation}.`);
  await audit(actor, "REGULATORY_REASSIGNED", "GovRegulatoryObligation", id, { ownerId });
  return { ok: true };
}

export async function history(actor: Actor, id: string) {
  await gate(actor);
  const rows = await prisma.govRegulatoryEvent.findMany({
    where: { obligationId: id },
    orderBy: { createdAt: "desc" },
  });
  const who = await people(rows.map((r) => r.actorId));
  return rows.map((e) => ({
    id: e.id,
    action: e.action,
    note: e.note,
    by: nameOf(who, e.actorId),
    at: e.createdAt.toISOString(),
  }));
}

/** Escalate deadlines within three days (or past) to the Principal. Safe to run daily. */
export async function escalateDue(actor: Actor) {
  await gate(actor, true);
  const now = new Date();
  const rows = await prisma.govRegulatoryObligation.findMany({
    where: { status: "open", dueDate: { lte: new Date(now.getTime() + 3 * 86_400_000) } },
  });
  const principals = await prisma.user.findMany({
    where: { role: "PRINCIPAL", isActive: true },
    select: { id: true },
  });
  let escalated = 0;
  for (const r of rows) {
    if (!shouldEscalate(r.dueDate, r.lastEscalatedAt, now)) continue;
    await notify(
      [...principals.map((p) => p.id), r.ownerId],
      r.dueDate < now ? "Regulatory deadline missed" : "Regulatory deadline in 3 days",
      `${r.regulator}: ${r.obligation}, due ${r.dueDate.toISOString().slice(0, 10)}.`,
    );
    await prisma.govRegulatoryObligation.update({
      where: { id: r.id },
      data: {
        lastEscalatedAt: now,
        events: { create: { action: "escalated", actorId: actor.id } },
      },
    });
    escalated += 1;
  }
  await audit(actor, "REGULATORY_ESCALATION_RUN", "GovRegulatoryObligation", "sweep", {
    checked: rows.length,
    escalated,
  });
  return { checked: rows.length, escalated };
}
