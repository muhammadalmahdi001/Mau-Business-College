// B9 — service-request engine: students and alumni ask, staff handle, everyone can see where a request stands.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, personMap, type Actor } from "./b9-common.js";
import {
  HANDLER_MOVES,
  KINDS,
  OPEN_STATES,
  REQUESTER_MOVES,
  STATUS_TEXT,
  detailsProblem,
  handlerKinds,
  kindById,
  kindsFor,
  refNo,
} from "./b9-request-rules.js";

type Row = Awaited<ReturnType<typeof prisma.b9ServiceRequest.findUniqueOrThrow>>;
const view = (r: Row, names: Map<string, { name: string }>) => ({
  id: r.id,
  refNo: r.refNo,
  kind: r.kind,
  kindLabel: kindById(r.kind)?.label ?? r.kind,
  subject: r.subject,
  details: r.details,
  status: r.status,
  statusText: STATUS_TEXT[r.status] ?? r.status,
  requester: names.get(r.requesterId)?.name ?? "Unknown user",
  requesterRole: r.requesterRole,
  handler: r.handlerId ? (names.get(r.handlerId)?.name ?? "Unknown user") : "",
  decisionNote: r.decisionNote,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
  closedAt: r.closedAt?.toISOString() ?? null,
});

async function event(requestId: string, actorId: string, action: string, note = "") {
  await prisma.b9ServiceRequestEvent.create({ data: { requestId, actorId, action, note } });
}

export function catalogue(actor: Actor) {
  const toView = (k: (typeof KINDS)[number]) => ({
    id: k.id,
    label: k.label,
    blurb: k.blurb,
    fields: k.fields,
  });
  return {
    mayAsk: kindsFor(actor.role).map(toView),
    mayHandle: handlerKinds(actor.role).map((k) => ({ id: k.id, label: k.label })),
  };
}

export async function createRequest(
  actor: Actor,
  i: { kind: string; details: Record<string, unknown> },
) {
  const kind = kindById(i.kind);
  if (!kind) fail(400, "Choose one of the listed kinds of request.");
  if (!kind.audience.includes(actor.role))
    fail(403, `${kind.label} is not available to your account.`);
  const bad = detailsProblem(kind, i.details);
  if (bad) fail(400, bad);
  const open = await prisma.b9ServiceRequest.count({
    where: {
      requesterId: actor.id,
      kind: kind.id,
      status: { in: ["open", "in_progress", "needs_info"] },
    },
  });
  if (open >= 2)
    fail(
      409,
      `You already have ${open} open "${kind.label}" requests. Wait for one to be answered or cancel it.`,
    );
  const row = await prisma.b9ServiceRequest.create({
    data: {
      refNo: refNo(),
      kind: kind.id,
      requesterId: actor.id,
      requesterRole: actor.role,
      subject: kind.subject(i.details).slice(0, 200),
      details: i.details as never,
    },
  });
  await event(row.id, actor.id, "submitted");
  const handlers = await prisma.user.findMany({
    where: { role: { in: kind.handlers as never[] }, isActive: true },
    select: { id: true },
    take: 20,
  });
  await notify(
    handlers.map((h) => h.id),
    `New request ${row.refNo}`,
    row.subject,
  );
  await audit(actor, "B9_REQUEST_CREATED", row.id, { kind: kind.id });
  return view(row, await personMap([actor.id]));
}

export async function myRequests(actor: Actor) {
  const rows = await prisma.b9ServiceRequest.findMany({
    where: { requesterId: actor.id },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const names = await personMap(rows.flatMap((r) => [r.requesterId, r.handlerId]));
  return rows.map((r) => ({ ...view(r, names), moves: REQUESTER_MOVES[r.status] ?? [] }));
}

async function load(id: string): Promise<Row> {
  const r = await prisma.b9ServiceRequest.findUnique({ where: { id } });
  if (!r) fail(404, "Request not found.");
  return r;
}
const mayHandle = (actor: Actor, r: Row) =>
  !!kindById(r.kind)?.handlers.includes(actor.role) && r.requesterId !== actor.id;

export async function requestDetail(actor: Actor, id: string) {
  const r = await load(id);
  const mine = r.requesterId === actor.id;
  if (!mine && !mayHandle(actor, r)) fail(403, "You cannot see this request.");
  const events = await prisma.b9ServiceRequestEvent.findMany({
    where: { requestId: id },
    orderBy: { createdAt: "asc" },
  });
  const names = await personMap([r.requesterId, r.handlerId, ...events.map((e) => e.actorId)]);
  return {
    ...view(r, names),
    moves: mine ? (REQUESTER_MOVES[r.status] ?? []) : (HANDLER_MOVES[r.status] ?? []),
    timeline: events.map((e) => ({
      id: e.id,
      action: e.action,
      note: e.note,
      by: names.get(e.actorId)?.name ?? "Unknown user",
      at: e.createdAt.toISOString(),
    })),
  };
}

export async function queue(actor: Actor, f: { status?: string; kind?: string }) {
  const kinds = handlerKinds(actor.role).map((k) => k.id);
  if (!kinds.length) fail(403, "You do not handle any kind of request.");
  const where = {
    kind: f.kind && kinds.includes(f.kind) ? f.kind : { in: kinds },
    requesterId: { not: actor.id },
    ...(f.status === "all"
      ? {}
      : f.status
        ? { status: f.status }
        : { status: { in: ["open", "in_progress", "needs_info", "approved"] } }),
  };
  const rows = await prisma.b9ServiceRequest.findMany({
    where,
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  const names = await personMap(rows.flatMap((r) => [r.requesterId, r.handlerId]));
  return rows.map((r) => ({
    ...view(r, names),
    moves: HANDLER_MOVES[r.status] ?? [],
    ageDays: Math.floor((Date.now() - r.createdAt.getTime()) / 86_400_000),
  }));
}

async function move(
  actor: Actor,
  id: string,
  action: string,
  who: "handler" | "requester",
  to: string,
  note: string,
  extra: Record<string, unknown> = {},
) {
  const r = await load(id);
  if (who === "handler") {
    if (!mayHandle(actor, r))
      fail(403, "You do not handle this kind of request, or it is your own.");
  } else if (r.requesterId !== actor.id) fail(403, "Only the person who asked can do that.");
  const allowed = (who === "handler" ? HANDLER_MOVES : REQUESTER_MOVES)[r.status] ?? [];
  if (!allowed.includes(action))
    fail(409, `A request that is "${STATUS_TEXT[r.status] ?? r.status}" cannot be moved that way.`);
  const closing = ["rejected", "completed", "cancelled"].includes(to);
  const row = await prisma.b9ServiceRequest.update({
    where: { id },
    data: { status: to, updatedAt: new Date(), closedAt: closing ? new Date() : null, ...extra },
  });
  await event(id, actor.id, action, note);
  return row;
}

export async function take(actor: Actor, id: string) {
  const r = await move(actor, id, "take", "handler", "in_progress", "", { handlerId: actor.id });
  await notify([r.requesterId], `Request ${r.refNo} is being handled`, r.subject);
  return requestDetail(actor, id);
}
export async function ask(actor: Actor, id: string, note: string) {
  if (note.trim().length < 5) fail(400, "Say what you need from the person.");
  const r = await move(actor, id, "ask", "handler", "needs_info", note, { handlerId: actor.id });
  await notify([r.requesterId], `More information needed for ${r.refNo}`, note);
  return requestDetail(actor, id);
}
export async function respond(actor: Actor, id: string, note: string) {
  if (note.trim().length < 2) fail(400, "Write your reply.");
  const r = await move(actor, id, "respond", "requester", "in_progress", note);
  await notify([r.handlerId], `Reply on ${r.refNo}`, note);
  return requestDetail(actor, id);
}
export async function cancel(actor: Actor, id: string, note: string) {
  const r = await move(actor, id, "cancel", "requester", "cancelled", note);
  await notify([r.handlerId], `Request ${r.refNo} cancelled`, r.subject);
  return requestDetail(actor, id);
}
export async function decide(actor: Actor, id: string, to: "approved" | "rejected", note: string) {
  if (to === "rejected" && note.trim().length < 10)
    fail(400, "Give the reason in at least 10 characters so the person understands.");
  const r = await move(actor, id, "decide", "handler", to, note, {
    handlerId: actor.id,
    decisionNote: note,
  });
  await notify(
    [r.requesterId],
    `Request ${r.refNo} ${to === "approved" ? "approved" : "not approved"}`,
    note || r.subject,
  );
  return requestDetail(actor, id);
}
export async function complete(actor: Actor, id: string, note: string) {
  const r = await move(actor, id, "complete", "handler", "completed", note);
  await notify([r.requesterId], `Request ${r.refNo} is done`, note || r.subject);
  return requestDetail(actor, id);
}

export async function summary(actor: Actor) {
  const kinds = handlerKinds(actor.role).map((k) => k.id);
  if (!kinds.length) fail(403, "You do not handle any kind of request.");
  const rows = await prisma.b9ServiceRequest.groupBy({
    by: ["kind", "status"],
    where: { kind: { in: kinds } },
    _count: { _all: true },
  });
  return kinds.map((k) => ({
    kind: k,
    label: kindById(k)?.label ?? k,
    open: rows
      .filter((r) => r.kind === k && OPEN_STATES.includes(r.status))
      .reduce((n, r) => n + r._count._all, 0),
    done: rows
      .filter((r) => r.kind === k && ["completed", "rejected", "cancelled"].includes(r.status))
      .reduce((n, r) => n + r._count._all, 0),
  }));
}
void nameOf;
