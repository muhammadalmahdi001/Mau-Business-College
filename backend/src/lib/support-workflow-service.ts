// A31 SUP010/011/013/014/017-021/027/030/033 — escalate, reassign, reopen, refer, SLA config, workload, audit trail, notices.
import { prisma } from "./prisma.js";
import {
  ASSIGNABLE_ROLES,
  setTargetOverrides,
  responseSla,
  FIRST_RESPONSE_TARGET_HOURS,
  staffTicketFilter,
} from "./support-rules.js";
import * as R from "./support-workflow-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};
type Actor = { id: string; role: string };

let slaLoadedAt = 0;
/** Reads configured targets into the SLA rules; cached for 30 seconds so list views stay cheap. */
export async function loadSlaTargets(force = false) {
  if (!force && Date.now() - slaLoadedAt < 30_000) return;
  try {
    const rows = await prisma.supportSlaTarget.findMany();
    setTargetOverrides(Object.fromEntries(rows.map((r) => [r.priority, r.hours])));
    slaLoadedAt = Date.now();
  } catch {
    /* defaults stay in force */
  }
}
export async function getSla() {
  await loadSlaTargets(true);
  const rows = await prisma.supportSlaTarget.findMany();
  const m = new Map(rows.map((r) => [r.priority, r.hours]));
  return R.PRIORITIES.map((p) => ({
    priority: p,
    hours: m.get(p) ?? FIRST_RESPONSE_TARGET_HOURS[p],
    isDefault: !m.has(p),
  }));
}
export async function saveSla(
  targets: Partial<Record<(typeof R.PRIORITIES)[number], number>>,
  actorId: string,
) {
  const bad = R.checkSlaTargets(targets);
  if (bad) fail(400, bad);
  for (const [priority, hours] of Object.entries(targets)) {
    if (hours === undefined) continue;
    await prisma.supportSlaTarget.upsert({
      where: { priority },
      create: { priority, hours, updatedById: actorId },
      update: { hours, updatedById: actorId },
    });
  }
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "SUPPORT_SLA_CHANGED",
      entityType: "SupportSlaTarget",
      entityId: Object.keys(targets).join(",") || "none",
    },
  });
  return getSla();
}

async function ticketOrFail(actor: Actor, id: string) {
  const filter = staffTicketFilter(actor.role, actor.id);
  const t = await prisma.helpdeskTicket.findFirst({ where: { id, ...(filter ?? {}) } });
  if (!t) fail(404, "Ticket not found.");
  return t!;
}
const note = (ticketId: string, actor: Actor, body: string) =>
  prisma.ticketMessage.create({
    data: { ticketId, authorId: actor.id, authorRole: actor.role, body, internal: true },
  });

export async function escalate(actor: Actor, id: string, reason: string, toUserId?: string | null) {
  const t = await ticketOrFail(actor, id);
  const bad = R.escalationProblem(t, reason);
  if (bad) fail(409, bad);
  if (toUserId) {
    const u = await prisma.user.findFirst({
      where: { id: toUserId, isActive: true, role: { in: [...ASSIGNABLE_ROLES] as never } },
      select: { id: true },
    });
    if (!u) fail(400, "That person cannot be assigned tickets.");
  }
  const priority = R.escalatedPriority(t.priority);
  await prisma.$transaction([
    prisma.helpdeskTicket.update({
      where: { id },
      data: { status: "escalated", priority, ...(toUserId ? { assignedToId: toUserId } : {}) },
    }),
    prisma.ticketEvent.create({
      data: {
        ticketId: id,
        actorId: actor.id,
        type: "status",
        fromValue: t.status,
        toValue: "escalated",
      },
    }),
    ...(priority !== t.priority
      ? [
          prisma.ticketEvent.create({
            data: {
              ticketId: id,
              actorId: actor.id,
              type: "priority",
              fromValue: t.priority,
              toValue: priority,
            },
          }),
        ]
      : []),
    ...(toUserId && toUserId !== t.assignedToId
      ? [
          prisma.ticketEvent.create({
            data: {
              ticketId: id,
              actorId: actor.id,
              type: "assigned",
              fromValue: t.assignedToId,
              toValue: toUserId,
            },
          }),
        ]
      : []),
    prisma.ticketMessage.create({
      data: {
        ticketId: id,
        authorId: actor.id,
        authorRole: actor.role,
        body: `Escalated: ${reason.trim()}`,
        internal: true,
      },
    }),
  ]);
  return { ok: true, priority };
}

export async function reassign(actor: Actor, id: string, toUserId: string, reason: string) {
  const t = await ticketOrFail(actor, id);
  const staff = await prisma.user.findFirst({
    where: { id: toUserId, isActive: true, role: { in: [...ASSIGNABLE_ROLES] as never } },
    select: { id: true },
  });
  const bad = R.reassignProblem(t, toUserId, !!staff, reason);
  if (bad) fail(409, bad);
  await prisma.$transaction([
    prisma.helpdeskTicket.update({ where: { id }, data: { assignedToId: toUserId } }),
    prisma.ticketEvent.create({
      data: {
        ticketId: id,
        actorId: actor.id,
        type: "assigned",
        fromValue: t.assignedToId,
        toValue: toUserId,
      },
    }),
    prisma.ticketMessage.create({
      data: {
        ticketId: id,
        authorId: actor.id,
        authorRole: actor.role,
        body: `Reassigned: ${reason.trim()}`,
        internal: true,
      },
    }),
  ]);
  await prisma.notification
    .create({
      data: {
        userId: toUserId,
        title: "A support ticket was assigned to you",
        body: t.subject.slice(0, 100),
        channel: "in_app",
      },
    })
    .catch(() => undefined);
  return { ok: true };
}

/** The ticket's raiser or staff may reopen. */
export async function reopen(actor: Actor, id: string, reason: string, asStaff: boolean) {
  const t = await prisma.helpdeskTicket.findUnique({ where: { id } });
  if (!t || (!asStaff && t.raisedById !== actor.id)) fail(404, "Ticket not found.");
  const count = await prisma.ticketEvent.count({ where: { ticketId: id, type: "reopened" } });
  const bad = R.reopenProblem(t!, count, reason, new Date());
  if (bad) fail(409, bad);
  await prisma.$transaction([
    prisma.helpdeskTicket.update({
      where: { id },
      data: { status: "open", resolvedAt: null, resolvedById: null },
    }),
    prisma.ticketEvent.create({
      data: {
        ticketId: id,
        actorId: actor.id,
        type: "reopened",
        fromValue: "resolved",
        toValue: "open",
      },
    }),
    prisma.ticketMessage.create({
      data: {
        ticketId: id,
        authorId: actor.id,
        authorRole: actor.role,
        body: `Reopened: ${reason.trim()}`,
        internal: false,
      },
    }),
  ]);
  return { ok: true };
}

export async function refer(
  actor: Actor,
  id: string,
  input: { type: string; toUserId: string; note: string },
) {
  const t = await ticketOrFail(actor, id);
  const target = await prisma.user.findFirst({
    where: { id: input.toUserId, isActive: true },
    select: { id: true, role: true },
  });
  const open = await prisma.ticketReferral.count({
    where: { ticketId: id, type: input.type, status: { in: ["open", "accepted"] } },
  });
  const bad = R.referralProblem(input.type, target?.role ?? null, input.note, open);
  if (bad) fail(400, bad);
  const row = await prisma.ticketReferral.create({
    data: {
      ticketId: id,
      type: input.type,
      toUserId: input.toUserId,
      note: input.note.trim(),
      createdById: actor.id,
    },
  });
  await prisma.notification
    .create({
      data: {
        userId: input.toUserId,
        title: `Support referral (${input.type})`,
        body: t.subject.slice(0, 100),
        channel: "in_app",
      },
    })
    .catch(() => undefined);
  return row;
}
export async function myReferrals(userId: string) {
  const rows = await prisma.ticketReferral.findMany({
    where: { toUserId: userId, status: { in: ["open", "accepted"] } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const ts = await prisma.helpdeskTicket.findMany({
    where: { id: { in: rows.map((r) => r.ticketId) } },
    select: { id: true, subject: true },
  });
  const m = new Map(ts.map((t) => [t.id, t.subject]));
  return rows.map((r) => ({ ...r, subject: m.get(r.ticketId) ?? "" }));
}
export async function ticketReferrals(actor: Actor, id: string) {
  await ticketOrFail(actor, id);
  return prisma.ticketReferral.findMany({
    where: { ticketId: id },
    orderBy: { createdAt: "desc" },
  });
}
export async function decideReferral(
  actorId: string,
  referralId: string,
  to: string,
  outcomeNote?: string | null,
) {
  const r = await prisma.ticketReferral.findUnique({ where: { id: referralId } });
  if (!r || r.toUserId !== actorId) fail(404, "Referral not found.");
  const bad = R.referralMoveProblem(r!.status, to, outcomeNote);
  if (bad) fail(409, bad);
  return prisma.ticketReferral.update({
    where: { id: referralId },
    data: { status: to, outcomeNote: outcomeNote?.trim() || null, decidedAt: new Date() },
  });
}

export async function workloadReport(actor: Actor) {
  await loadSlaTargets();
  const filter = staffTicketFilter(actor.role, actor.id);
  const rows = await prisma.helpdeskTicket.findMany({
    where: { status: { not: "resolved" }, ...(filter ?? {}) },
    select: {
      assignedToId: true,
      status: true,
      priority: true,
      createdAt: true,
      firstResponseAt: true,
      resolvedAt: true,
    },
    take: 5000,
  });
  const now = new Date();
  const w = R.workload(
    rows.map((r) => ({
      assigneeId: r.assignedToId,
      status: r.status,
      createdAt: r.createdAt,
      overdue: responseSla({ ...r }, now).state === "overdue",
    })),
    now,
  );
  const users = await prisma.user.findMany({
    where: { id: { in: w.list.map((x) => x.assigneeId).filter((x): x is string => !!x) } },
    select: { id: true, email: true },
  });
  const m = new Map(users.map((u) => [u.id, u.email]));
  return {
    ...w,
    list: w.list.map((x) => ({
      ...x,
      name: x.assigneeId ? (m.get(x.assigneeId) ?? "") : "Unassigned",
    })),
  };
}

export async function audit(actor: Actor, id: string) {
  await ticketOrFail(actor, id);
  const [events, referrals, messages] = await Promise.all([
    prisma.ticketEvent.findMany({ where: { ticketId: id } }),
    prisma.ticketReferral.findMany({
      where: { ticketId: id },
      select: { createdAt: true, createdById: true, type: true, status: true },
    }),
    prisma.ticketMessage.findMany({
      where: { ticketId: id },
      select: { createdAt: true, authorId: true, internal: true },
    }),
  ]);
  const trail = R.auditTrail(events, referrals, messages);
  const users = await prisma.user.findMany({
    where: {
      id: { in: [...new Set(trail.map((t) => t.actorId).filter((x): x is string => !!x))] },
    },
    select: { id: true, email: true },
  });
  const m = new Map(users.map((u) => [u.id, u.email]));
  return trail.map((t) => ({ ...t, actor: t.actorId ? (m.get(t.actorId) ?? "") : "" }));
}

export async function createNotice(
  input: { title: string; body: string; startsAt: Date; endsAt: Date },
  actorId: string,
) {
  const bad = R.noticeProblem(input);
  if (bad) fail(400, bad);
  return prisma.supportNotice.create({
    data: { ...input, title: input.title.trim(), body: input.body.trim(), createdById: actorId },
  });
}
export async function retractNotice(id: string) {
  const n = await prisma.supportNotice.findUnique({ where: { id } });
  if (!n || n.retractedAt) fail(404, "Notice not found.");
  return prisma.supportNotice.update({ where: { id }, data: { retractedAt: new Date() } });
}
export async function listNotices(all: boolean) {
  const now = new Date();
  const rows = await prisma.supportNotice.findMany({
    where: all ? {} : { retractedAt: null, startsAt: { lte: now }, endsAt: { gt: now } },
    orderBy: { startsAt: "desc" },
    take: 50,
  });
  return rows.map((r) => ({ ...r, active: R.noticeActive(r, now) }));
}
