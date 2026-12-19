// B2 HRM-027 — staff grievances: confidential intake, investigator assignment, outcome.
import { prisma } from "./prisma.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import { audit, fail, notify, people, nameOf, type Actor } from "./hr-common.js";
import {
  assignGrievanceProblem,
  caseNumber,
  grievanceMoveProblem,
  grievanceProblem,
  grievanceSla,
} from "./hr-exit-rules.js";

export async function raise(
  actor: Actor,
  i: { category: string; summary: string; detail: string; againstUserId?: string | null },
) {
  const bad = grievanceProblem({
    category: i.category,
    summary: i.summary,
    detail: i.detail,
    against: i.againstUserId,
    selfId: actor.id,
  });
  if (bad) fail(400, bad);
  if (
    i.againstUserId &&
    !(await prisma.user.findUnique({ where: { id: i.againstUserId }, select: { id: true } }))
  )
    fail(404, "The person named could not be found.");
  const year = new Date().getUTCFullYear();
  const seq =
    (await prisma.hrGrievance.count({ where: { caseNumber: { startsWith: `GRV-${year}-` } } })) + 1;
  const g = await prisma.hrGrievance.create({
    data: {
      caseNumber: caseNumber(year, seq),
      raisedById: actor.id,
      category: i.category,
      summary: i.summary.trim(),
      detail: i.detail.trim(),
      againstUserId: i.againstUserId ?? null,
      events: { create: { action: "received", actorId: actor.id } },
    },
  });
  const hr = await prisma.user.findMany({
    where: { role: "HR_OFFICER", isActive: true },
    select: { id: true },
    take: 10,
  });
  await notify(
    hr.map((h) => h.id),
    `New grievance ${g.caseNumber}`,
    "A confidential grievance needs assigning.",
  );
  await audit(actor, "GRIEVANCE_RAISE", "HrGrievance", g.id, { category: i.category });
  return { id: g.id, caseNumber: g.caseNumber };
}

export async function mine(userId: string) {
  const rows = await prisma.hrGrievance.findMany({
    where: { raisedById: userId },
    orderBy: { createdAt: "desc" },
    include: { events: { where: { visibleToRaiser: true }, orderBy: { createdAt: "asc" } } },
  });
  return rows.map((g) => ({
    id: g.id,
    caseNumber: g.caseNumber,
    category: g.category,
    summary: g.summary,
    status: g.status,
    outcome: g.status === "resolved" ? g.outcome : null,
    createdAt: g.createdAt,
    events: g.events.map((e) => ({ id: e.id, action: e.action, note: e.note, at: e.createdAt })),
  }));
}

export async function withdrawMine(actor: Actor, id: string) {
  const g = await prisma.hrGrievance.findUnique({ where: { id } });
  if (!g || g.raisedById !== actor.id) fail(404, "Grievance not found.");
  if (["resolved", "withdrawn"].includes(g.status))
    fail(409, `This grievance is already ${g.status}.`);
  await prisma.hrGrievance.update({
    where: { id },
    data: { status: "withdrawn", events: { create: { action: "withdrawn", actorId: actor.id } } },
  });
  return { ok: true };
}

export async function queue(actor: Actor, status?: string) {
  await assertBusinessRecordAccess(actor, "hr_grievance");
  const rows = await prisma.hrGrievance.findMany({
    where: status ? { status } : { status: { in: ["received", "investigating", "escalated"] } },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  const who = await people(rows.flatMap((g) => [g.raisedById, g.againstUserId, g.assignedToId]));
  const now = new Date();
  return rows
    .filter((g) => g.raisedById !== actor.id && g.againstUserId !== actor.id)
    .map((g) => ({
      id: g.id,
      caseNumber: g.caseNumber,
      category: g.category,
      summary: g.summary,
      status: g.status,
      raisedBy: nameOf(who, g.raisedById),
      against: nameOf(who, g.againstUserId),
      assignedTo: nameOf(who, g.assignedToId),
      createdAt: g.createdAt,
      sla: grievanceSla(g.status, g.createdAt, g.resolvedAt, now),
    }));
}

export async function detail(actor: Actor, id: string) {
  await assertBusinessRecordAccess(actor, "hr_grievance");
  const g = await prisma.hrGrievance.findUnique({
    where: { id },
    include: { events: { orderBy: { createdAt: "asc" } } },
  });
  if (!g) fail(404, "Grievance not found.");
  if (g.raisedById === actor.id || g.againstUserId === actor.id)
    fail(403, "You are a party to this grievance and cannot open it as a handler.");
  const who = await people([
    g.raisedById,
    g.againstUserId,
    g.assignedToId,
    ...g.events.map((e) => e.actorId),
  ]);
  return {
    id: g.id,
    caseNumber: g.caseNumber,
    category: g.category,
    summary: g.summary,
    detail: g.detail,
    status: g.status,
    outcome: g.outcome,
    raisedBy: nameOf(who, g.raisedById),
    against: nameOf(who, g.againstUserId),
    assignedTo: nameOf(who, g.assignedToId),
    assignedToId: g.assignedToId,
    events: g.events.map((e) => ({
      id: e.id,
      action: e.action,
      note: e.note,
      by: nameOf(who, e.actorId),
      at: e.createdAt,
      visibleToRaiser: e.visibleToRaiser,
    })),
  };
}

export async function assign(actor: Actor, id: string, assigneeId: string) {
  await assertBusinessRecordAccess(actor, "hr_grievance", { write: true });
  const g = await prisma.hrGrievance.findUnique({ where: { id } });
  if (!g) fail(404, "Grievance not found.");
  if (["resolved", "withdrawn"].includes(g.status))
    fail(409, `This grievance is already ${g.status}.`);
  const bad = assignGrievanceProblem(assigneeId, g.raisedById, g.againstUserId);
  if (bad) fail(409, bad);
  const u = await prisma.user.findUnique({
    where: { id: assigneeId },
    select: { role: true, isActive: true },
  });
  if (!u?.isActive) fail(404, "Investigator not found.");
  await assertBusinessRecordAccess({ id: assigneeId, role: u.role }, "hr_grievance");
  await prisma.hrGrievance.update({
    where: { id },
    data: {
      assignedToId: assigneeId,
      status: g.status === "received" ? "investigating" : g.status,
      events: { create: { action: "assigned", actorId: actor.id, visibleToRaiser: false } },
    },
  });
  await notify(
    [assigneeId],
    `Grievance ${g.caseNumber} assigned to you`,
    "Open the grievance desk.",
  );
  await notify(
    [g.raisedById],
    "Your grievance is being looked at",
    `${g.caseNumber} has been assigned to an investigator.`,
  );
  await audit(actor, "GRIEVANCE_ASSIGN", "HrGrievance", id, { assigneeId });
  return { ok: true };
}

export async function move(
  actor: Actor,
  id: string,
  to: string,
  note: string,
  visibleToRaiser = true,
) {
  await assertBusinessRecordAccess(actor, "hr_grievance", { write: true });
  const g = await prisma.hrGrievance.findUnique({ where: { id } });
  if (!g) fail(404, "Grievance not found.");
  const bad = grievanceMoveProblem({
    from: g.status,
    to,
    note,
    assigneeId: g.assignedToId,
    actorId: actor.id,
    raiserId: g.raisedById,
    againstId: g.againstUserId,
  });
  if (bad) fail(409, bad);
  await prisma.hrGrievance.update({
    where: { id },
    data: {
      status: to,
      outcome: to === "resolved" ? note.trim() : g.outcome,
      resolvedAt: to === "resolved" ? new Date() : g.resolvedAt,
      events: {
        create: { action: to, note: note.trim() || null, actorId: actor.id, visibleToRaiser },
      },
    },
  });
  if (to === "resolved")
    await notify(
      [g.raisedById],
      "Your grievance was resolved",
      `${g.caseNumber}: open it to read the outcome.`,
    );
  await audit(actor, "GRIEVANCE_MOVE", "HrGrievance", id, { to });
  return { ok: true };
}

export async function addNote(actor: Actor, id: string, note: string, visibleToRaiser: boolean) {
  await assertBusinessRecordAccess(actor, "hr_grievance", { write: true });
  const g = await prisma.hrGrievance.findUnique({ where: { id } });
  if (!g) fail(404, "Grievance not found.");
  if (g.raisedById === actor.id || g.againstUserId === actor.id)
    fail(403, "You are a party to this grievance.");
  if (note.trim().length < 3) fail(400, "Write a note.");
  await prisma.hrGrievanceEvent.create({
    data: {
      grievanceId: id,
      action: "note",
      note: note.trim(),
      actorId: actor.id,
      visibleToRaiser,
    },
  });
  return { ok: true };
}
