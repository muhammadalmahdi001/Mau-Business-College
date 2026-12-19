// B6 ALU-006 alumni communications and EMP-009 employer communication.
// Broadcasts: drafted, then approved by a second person when the audience is 50 or more or the purpose is fundraising or a service notice, then sent.
// Sending asks the preference engine for every recipient, so an opted-out or paused person gets nothing optional; every skip is recorded with its reason.
// Threads: a two-sided conversation between the college and one employer. An employer sees only its own threads; a supervisor only those about assigned trainees.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { alumniUserIds, canActAsManager, placementIdsFor, seatOf } from "./b6-org.js";
import { decideMany } from "./b6-pref-service.js";
import * as R from "./b6-msg-rules.js";

export const SENDERS = [
  "CAREER_OFFICER",
  "ATTACHMENT_OFFICER",
  "REGISTRAR",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "SUPER_ADMIN",
] as const;
export const APPROVERS = ["REGISTRAR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"] as const;
export const VIEWERS = [...SENDERS, "QA_OFFICER", "AUDITOR"] as const;
export const COLLEGE_DESK = [
  "ATTACHMENT_OFFICER",
  "CAREER_OFFICER",
  "REGISTRAR",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "SUPER_ADMIN",
] as const;
const isIn = (l: readonly string[], r: string) => l.includes(r);
const mayView = (a: Actor) => {
  if (!isIn(VIEWERS, a.role)) fail(403, "Not available for your role.");
};
const maySend = (a: Actor) => {
  if (!isIn(SENDERS, a.role)) fail(403, "Your role cannot write broadcasts.");
};
const audienceRoleOk = (role: string, audience: string) =>
  (audience === "alumni"
    ? ["CAREER_OFFICER", "REGISTRAR", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"]
    : [
        "ATTACHMENT_OFFICER",
        "CAREER_OFFICER",
        "REGISTRAR",
        "DEPUTY_PRINCIPAL",
        "PRINCIPAL",
        "SUPER_ADMIN",
      ]
  ).includes(role);

export async function options(actor: Actor) {
  mayView(actor);
  const [programmes, sectors] = await Promise.all([
    prisma.programme.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true },
      take: 200,
    }),
    prisma.employer.findMany({
      where: { sector: { not: null } },
      select: { sector: true },
      distinct: ["sector"],
      take: 100,
    }),
  ]);
  const thisYear = new Date().getUTCFullYear();
  return {
    audiences: R.AUDIENCES,
    purposes: R.PURPOSES,
    approvalFrom: R.APPROVAL_FROM,
    programmes,
    sectors: sectors.map((s) => s.sector as string).sort(),
    years: Array.from({ length: 12 }, (_, i) => thisYear - i),
    canSend: isIn(SENDERS, actor.role),
    canApprove: isIn(APPROVERS, actor.role),
  };
}
async function recipients(audience: string, seg: R.Segment): Promise<string[]> {
  if (audience === "alumni")
    return (
      await alumniUserIds({ graduationYears: seg.graduationYears, programmeIds: seg.programmeIds })
    ).map((a) => a.id);
  const sectors = seg.sectors ?? [];
  const emps = await prisma.employer.findMany({
    where: sectors.length ? { sector: { in: sectors } } : {},
    select: { id: true, employerProfile: { select: { userId: true } } },
    take: 2000,
  });
  const orgs = await prisma.b6EmployerOrgUser.findMany({
    where: {
      employerId: { in: emps.map((e) => e.id) },
      status: "active",
      orgRole: { in: ["owner", "manager"] },
    },
    select: { userId: true },
  });
  const active = await prisma.user.findMany({
    where: {
      id: {
        in: [...emps.map((e) => e.employerProfile?.userId), ...orgs.map((o) => o.userId)].filter(
          (x): x is string => !!x,
        ),
      },
      isActive: true,
      role: "EMPLOYER",
    },
    select: { id: true },
  });
  return active.map((u) => u.id);
}
export async function preview(actor: Actor, audience: string, purpose: string, segment: R.Segment) {
  mayView(actor);
  const ids = await recipients(audience, segment);
  const dec = await decideMany(ids, purpose);
  const reasons: Record<string, number> = {};
  for (const d of dec.values()) if (!d.allow) reasons[d.reason] = (reasons[d.reason] ?? 0) + 1;
  const skipped = Object.values(reasons).reduce((a, b) => a + b, 0);
  return {
    total: ids.length,
    willReceive: ids.length - skipped,
    skipped,
    reasons,
    needsApproval: R.needsApproval(purpose, ids.length),
  };
}
const shape = (b: any, who: Map<string, any>) => ({
  id: b.id,
  code: b.code,
  audience: b.audience,
  purpose: b.purpose,
  subject: b.subject,
  body: b.body,
  segment: b.segment as R.Segment,
  status: b.status,
  createdBy: nameOf(who, b.createdById),
  submittedAt: b.submittedAt,
  approvedBy: nameOf(who, b.approvedById),
  approvedAt: b.approvedAt,
  rejectedNote: b.rejectedNote,
  sentAt: b.sentAt,
  recipientCount: b.recipientCount,
  skippedCount: b.skippedCount,
  createdAt: b.createdAt,
});
export async function list(actor: Actor, audience?: string) {
  mayView(actor);
  const rows = await prisma.b6Broadcast.findMany({
    where: audience ? { audience } : {},
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const who = await people(rows.flatMap((r) => [r.createdById, r.approvedById]));
  const items = rows.map((r) => shape(r, who));
  return {
    items,
    tally: {
      drafts: items.filter((i) => i.status === "draft").length,
      awaiting: items.filter((i) => i.status === "pending_approval").length,
      approved: items.filter((i) => i.status === "approved").length,
      sent: items.filter((i) => i.status === "sent").length,
    },
  };
}
export async function detail(actor: Actor, id: string) {
  mayView(actor);
  const b = await prisma.b6Broadcast.findUnique({ where: { id } });
  if (!b) fail(404, "That broadcast does not exist.");
  const [who, groups] = await Promise.all([
    people([b.createdById, b.approvedById]),
    prisma.b6BroadcastDelivery.groupBy({
      by: ["status", "reason"],
      where: { broadcastId: id },
      _count: { _all: true },
    }),
  ]);
  const read = await prisma.b6BroadcastDelivery.count({
    where: { broadcastId: id, readAt: { not: null } },
  });
  return {
    ...shape(b, who),
    delivered: groups
      .filter((g) => g.status === "delivered")
      .reduce((n, g) => n + g._count._all, 0),
    read,
    skipped: groups
      .filter((g) => g.status === "skipped")
      .map((g) => ({ reason: g.reason, count: g._count._all })),
  };
}
export async function create(
  actor: Actor,
  i: { audience: string; purpose: string; subject: string; body: string; segment: R.Segment },
) {
  maySend(actor);
  if (!audienceRoleOk(actor.role, i.audience))
    fail(
      403,
      i.audience === "alumni"
        ? "The career officer, registrar or principal's office writes to alumni."
        : "Your role cannot write to employers.",
    );
  const bad = R.broadcastProblem(i);
  if (bad) fail(400, bad);
  const now = new Date();
  const n =
    (await prisma.b6Broadcast.count({
      where: { createdAt: { gte: new Date(Date.UTC(now.getUTCFullYear(), 0, 1)) } },
    })) + 1;
  const row = await prisma.b6Broadcast.create({
    data: {
      code: R.broadcastCode(n, now),
      audience: i.audience,
      purpose: i.purpose,
      subject: i.subject.trim(),
      body: i.body.trim(),
      segment: i.segment as never,
      createdById: actor.id,
    },
  });
  await audit(actor, "BROADCAST_DRAFTED", "B6Broadcast", row.id, {
    code: row.code,
    audience: i.audience,
    purpose: i.purpose,
  });
  return { id: row.id, code: row.code };
}
export async function edit(
  actor: Actor,
  id: string,
  i: { subject: string; body: string; segment: R.Segment },
) {
  maySend(actor);
  const b = await prisma.b6Broadcast.findUnique({ where: { id } });
  if (!b) fail(404, "That broadcast does not exist.");
  if (b.createdById !== actor.id && actor.role !== "SUPER_ADMIN")
    fail(403, "Only the person who wrote it can edit it.");
  if (b.status !== "draft")
    fail(409, "Only a draft can be edited. Withdraw it from approval first.");
  const bad = R.broadcastProblem({ audience: b.audience, purpose: b.purpose, ...i });
  if (bad) fail(400, bad);
  await prisma.b6Broadcast.update({
    where: { id },
    data: { subject: i.subject.trim(), body: i.body.trim(), segment: i.segment as never },
  });
  return { ok: true };
}
export async function submit(actor: Actor, id: string) {
  maySend(actor);
  const b = await prisma.b6Broadcast.findUnique({ where: { id } });
  if (!b) fail(404, "That broadcast does not exist.");
  if (b.createdById !== actor.id && actor.role !== "SUPER_ADMIN")
    fail(403, "Only the person who wrote it can submit it.");
  if (b.status !== "draft") fail(409, `A ${b.status} broadcast cannot be submitted.`);
  const ids = await recipients(b.audience, b.segment as R.Segment);
  if (!ids.length) fail(409, "Nobody matches this audience, so there is nothing to send.");
  const approval = R.needsApproval(b.purpose, ids.length);
  await prisma.b6Broadcast.update({
    where: { id },
    data: {
      status: approval ? "pending_approval" : "approved",
      submittedAt: new Date(),
      ...(approval ? {} : { approvedAt: new Date(), approvedById: actor.id }),
    },
  });
  if (approval) {
    const to = await prisma.user.findMany({
      where: { role: { in: ["PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR"] }, isActive: true },
      select: { id: true },
      take: 10,
    });
    await notify(
      to.map((u) => u.id),
      `Broadcast ${b.code} needs approval`,
      `${b.subject} — ${ids.length} recipients.`,
    );
  }
  await audit(actor, "BROADCAST_SUBMITTED", "B6Broadcast", id, {
    recipients: ids.length,
    approvalNeeded: approval,
  });
  return { status: approval ? "pending_approval" : "approved", recipients: ids.length };
}
export async function decide(actor: Actor, id: string, approve: boolean, note: string) {
  if (!isIn(APPROVERS, actor.role))
    fail(403, "Only the Registrar, Deputy Principal or Principal can approve a broadcast.");
  const b = await prisma.b6Broadcast.findUnique({ where: { id } });
  if (!b) fail(404, "That broadcast does not exist.");
  if (b.status !== "pending_approval") fail(409, "That broadcast is not waiting for approval.");
  const bad = R.approvalProblem(actor.role, b.purpose, b.createdById, actor.id);
  if (bad) fail(403, bad);
  if (!approve && note.trim().length < 15)
    fail(400, "Say what to change, in at least 15 characters.");
  await prisma.b6Broadcast.update({
    where: { id },
    data: approve
      ? { status: "approved", approvedById: actor.id, approvedAt: new Date() }
      : { status: "draft", rejectedNote: note.trim() },
  });
  await audit(actor, approve ? "BROADCAST_APPROVED" : "BROADCAST_RETURNED", "B6Broadcast", id, {});
  await notify(
    [b.createdById],
    `Broadcast ${b.code} ${approve ? "approved" : "returned"}`,
    approve ? "You can send it now." : note.trim(),
  );
  return { ok: true };
}
export async function cancel(actor: Actor, id: string) {
  maySend(actor);
  const b = await prisma.b6Broadcast.findUnique({ where: { id } });
  if (!b) fail(404, "That broadcast does not exist.");
  if (!R.canMove(b.status, "cancelled")) fail(409, `A ${b.status} broadcast cannot be cancelled.`);
  if (b.createdById !== actor.id && !isIn(APPROVERS, actor.role))
    fail(403, "Only the author or an approver can cancel it.");
  await prisma.b6Broadcast.update({ where: { id }, data: { status: "cancelled" } });
  await audit(actor, "BROADCAST_CANCELLED", "B6Broadcast", id, {});
  return { ok: true };
}
export async function send(actor: Actor, id: string) {
  maySend(actor);
  const b = await prisma.b6Broadcast.findUnique({ where: { id } });
  if (!b) fail(404, "That broadcast does not exist.");
  if (!R.canMove(b.status, "sent"))
    fail(409, b.status === "sent" ? "Already sent." : "Only an approved broadcast can be sent.");
  // claim it first so two clicks cannot send twice
  const claim = await prisma.b6Broadcast.updateMany({
    where: { id, status: "approved" },
    data: { status: "sent", sentAt: new Date(), sentById: actor.id },
  });
  if (!claim.count) fail(409, "Already sent.");
  const ids = await recipients(b.audience, b.segment as R.Segment);
  const dec = await decideMany(ids, b.purpose);
  const go = ids.filter((u) => dec.get(u)?.allow);
  await prisma.b6BroadcastDelivery.createMany({
    data: ids.map((u) => ({
      broadcastId: id,
      userId: u,
      status: dec.get(u)?.allow ? "delivered" : "skipped",
      reason: dec.get(u)?.allow ? null : (dec.get(u)?.reason ?? "opted_out"),
    })),
  });
  await prisma.b6Broadcast.update({
    where: { id },
    data: { recipientCount: go.length, skippedCount: ids.length - go.length },
  });
  await notify(go, b.subject, "A new message is in your portal inbox.");
  await audit(actor, "BROADCAST_SENT", "B6Broadcast", id, {
    delivered: go.length,
    skipped: ids.length - go.length,
    purpose: b.purpose,
  });
  return { delivered: go.length, skipped: ids.length - go.length };
}
// ---- recipient inbox (alumni and employers)
export async function inbox(actor: Actor) {
  if (!["ALUMNUS", "EMPLOYER"].includes(actor.role))
    fail(403, "This inbox is for alumni and employers.");
  const ds = await prisma.b6BroadcastDelivery.findMany({
    where: { userId: actor.id, status: "delivered" },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const bs = await prisma.b6Broadcast.findMany({
    where: { id: { in: ds.map((d) => d.broadcastId) } },
  });
  const bm = new Map(bs.map((b) => [b.id, b]));
  return {
    unread: ds.filter((d) => !d.readAt).length,
    items: ds
      .map((d) => {
        const b = bm.get(d.broadcastId);
        return b
          ? {
              id: d.id,
              subject: b.subject,
              body: b.body,
              purpose: b.purpose,
              sentAt: b.sentAt,
              read: !!d.readAt,
            }
          : null;
      })
      .filter(Boolean),
  };
}
export async function markRead(actor: Actor, deliveryId: string) {
  const r = await prisma.b6BroadcastDelivery.updateMany({
    where: { id: deliveryId, userId: actor.id, readAt: null },
    data: { readAt: new Date() },
  });
  return { ok: true, changed: r.count };
}

// ---- employer threads
const shapeThread = (t: any, last: any, unread: number, emp: string) => ({
  id: t.id,
  code: t.code,
  subject: t.subject,
  employer: emp,
  employerId: t.employerId,
  placementId: t.placementId,
  status: t.status,
  lastMessageAt: t.lastMessageAt,
  lastSide: last?.side ?? null,
  preview: last ? String(last.body).slice(0, 120) : "",
  unread,
  clock: R.replyClock(last?.side ?? null, t.lastMessageAt, t.status, new Date()),
  createdAt: t.createdAt,
});
export async function collegeThreads(actor: Actor, status?: string) {
  mayView(actor);
  const ts = await prisma.b6Thread.findMany({
    where: status ? { status } : {},
    orderBy: { lastMessageAt: "desc" },
    take: 200,
  });
  const [ms, emps] = await Promise.all([
    prisma.b6ThreadMessage.findMany({
      where: { threadId: { in: ts.map((t) => t.id) } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.employer.findMany({
      where: { id: { in: ts.map((t) => t.employerId) } },
      select: { id: true, name: true },
    }),
  ]);
  const em = new Map(emps.map((e) => [e.id, e.name]));
  const items = ts.map((t) => {
    const mine = ms.filter((m) => m.threadId === t.id);
    return shapeThread(
      t,
      mine[0],
      mine.filter((m) => m.side === "employer" && !m.readByOtherAt).length,
      em.get(t.employerId) ?? "—",
    );
  });
  return {
    items,
    tally: {
      open: items.filter((i) => i.status === "open").length,
      waitingForCollege: items.filter((i) => i.clock.waiting).length,
      late: items.filter((i) => i.clock.late).length,
    },
  };
}
export async function employerChoices(actor: Actor) {
  if (!isIn(COLLEGE_DESK, actor.role))
    fail(403, "Your role cannot start a conversation with an employer.");
  const emps = await prisma.employer.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      placements: {
        where: { status: { in: ["pending", "active"] } },
        select: { id: true, student: { select: { fullName: true } } },
      },
    },
    take: 500,
  });
  return emps.map((e) => ({
    id: e.id,
    name: e.name,
    placements: e.placements.map((p) => ({ id: p.id, label: p.student.fullName })),
  }));
}
async function loadThread(id: string) {
  const t = await prisma.b6Thread.findUnique({ where: { id } });
  if (!t) fail(404, "That conversation does not exist.");
  return t;
}
async function messagesOf(t: any, viewerSide: "college" | "employer") {
  const ms = await prisma.b6ThreadMessage.findMany({
    where: { threadId: t.id },
    orderBy: { createdAt: "asc" },
    take: 500,
  });
  const who = await people(ms.map((m) => m.authorId));
  const other = viewerSide === "college" ? "employer" : "college";
  await prisma.b6ThreadMessage.updateMany({
    where: { threadId: t.id, side: other, readByOtherAt: null },
    data: { readByOtherAt: new Date() },
  });
  const emp = await prisma.employer.findUnique({
    where: { id: t.employerId },
    select: { name: true },
  });
  const pl = t.placementId
    ? await prisma.attachmentPlacement.findUnique({
        where: { id: t.placementId },
        select: { student: { select: { fullName: true } } },
      })
    : null;
  return {
    thread: {
      id: t.id,
      code: t.code,
      subject: t.subject,
      status: t.status,
      employer: emp?.name ?? "",
      about: pl?.student.fullName ?? null,
    },
    messages: ms.map((m) => ({
      id: m.id,
      side: m.side,
      author: nameOf(who, m.authorId, m.side === "college" ? "College" : "Employer"),
      body: m.body,
      at: m.createdAt,
      mine: viewerSide === m.side,
    })),
  };
}
export async function collegeThread(actor: Actor, id: string) {
  mayView(actor);
  return messagesOf(await loadThread(id), "college");
}
export async function startCollegeThread(
  actor: Actor,
  i: { employerId: string; placementId?: string | null; subject: string; body: string },
) {
  if (!isIn(COLLEGE_DESK, actor.role))
    fail(403, "Your role cannot start a conversation with an employer.");
  const bad = R.threadProblem(i);
  if (bad) fail(400, bad);
  const emp = await prisma.employer.findUnique({
    where: { id: i.employerId },
    select: { id: true },
  });
  if (!emp) fail(404, "That employer does not exist.");
  if (i.placementId) {
    const p = await prisma.attachmentPlacement.findUnique({
      where: { id: i.placementId },
      select: { employerId: true },
    });
    if (!p || p.employerId !== i.employerId)
      fail(400, "That trainee is not placed with this employer.");
  }
  const now = new Date();
  const n =
    (await prisma.b6Thread.count({
      where: { createdAt: { gte: new Date(Date.UTC(now.getUTCFullYear(), 0, 1)) } },
    })) + 1;
  const t = await prisma.b6Thread.create({
    data: {
      code: R.threadCode(n, now),
      subject: i.subject.trim(),
      employerId: i.employerId,
      placementId: i.placementId ?? null,
      createdById: actor.id,
    },
  });
  await prisma.b6ThreadMessage.create({
    data: { threadId: t.id, authorId: actor.id, side: "college", body: i.body.trim() },
  });
  await audit(actor, "EMPLOYER_THREAD_STARTED", "B6Thread", t.id, { code: t.code });
  await notifyEmployer(i.employerId, `Message from the college: ${t.subject}`);
  return { id: t.id, code: t.code };
}
async function notifyEmployer(employerId: string, title: string) {
  const [p, o] = await Promise.all([
    prisma.employerProfile.findUnique({ where: { employerId }, select: { userId: true } }),
    prisma.b6EmployerOrgUser.findMany({
      where: { employerId, status: "active", orgRole: { in: ["owner", "manager"] } },
      select: { userId: true },
    }),
  ]);
  await notify(
    [p?.userId, ...o.map((x) => x.userId)],
    title,
    "Open Messages in your employer portal to read and reply.",
  );
}
export async function collegePost(actor: Actor, id: string, body: string) {
  if (!isIn(COLLEGE_DESK, actor.role)) fail(403, "Your role cannot reply to employers.");
  const t = await loadThread(id);
  if (t.status !== "open") fail(409, "This conversation is closed.");
  const bad = R.messageProblem(body);
  if (bad) fail(400, bad);
  await prisma.$transaction([
    prisma.b6ThreadMessage.create({
      data: { threadId: id, authorId: actor.id, side: "college", body: body.trim() },
    }),
    prisma.b6Thread.update({ where: { id }, data: { lastMessageAt: new Date() } }),
  ]);
  await notifyEmployer(t.employerId, `Reply from the college: ${t.subject}`);
  return { ok: true };
}
export async function collegeClose(actor: Actor, id: string) {
  if (!isIn(COLLEGE_DESK, actor.role)) fail(403, "Your role cannot close conversations.");
  const t = await loadThread(id);
  if (t.status !== "open") fail(409, "Already closed.");
  await prisma.b6Thread.update({ where: { id }, data: { status: "closed", closedAt: new Date() } });
  await audit(actor, "EMPLOYER_THREAD_CLOSED", "B6Thread", id, {});
  return { ok: true };
}
async function mayUseThread(actor: Actor, t: { employerId: string; placementId: string | null }) {
  const seat = await seatOf(actor);
  if (seat.employerId !== t.employerId)
    fail(403, "That conversation belongs to another organisation.");
  if (t.placementId && !canActAsManager(seat)) {
    const ok = await placementIdsFor(actor, seat);
    if (!ok.includes(t.placementId))
      fail(403, "That conversation is about a trainee who is not assigned to you.");
  }
  return seat;
}
export async function employerThreads(actor: Actor) {
  const seat = await seatOf(actor);
  const ts = await prisma.b6Thread.findMany({
    where: { employerId: seat.employerId },
    orderBy: { lastMessageAt: "desc" },
    take: 100,
  });
  const allowed = canActAsManager(seat) ? null : new Set(await placementIdsFor(actor, seat));
  const vis = ts.filter((t) => !allowed || !t.placementId || allowed.has(t.placementId));
  const ms = await prisma.b6ThreadMessage.findMany({
    where: { threadId: { in: vis.map((t) => t.id) } },
    orderBy: { createdAt: "desc" },
  });
  return {
    employer: seat.employerName,
    canWrite: seat.orgRole !== "viewer",
    items: vis.map((t) => {
      const mine = ms.filter((m) => m.threadId === t.id);
      return shapeThread(
        t,
        mine[0],
        mine.filter((m) => m.side === "college" && !m.readByOtherAt).length,
        seat.employerName,
      );
    }),
  };
}
export async function employerThread(actor: Actor, id: string) {
  const t = await loadThread(id);
  await mayUseThread(actor, t);
  return messagesOf(t, "employer");
}
export async function employerStart(
  actor: Actor,
  i: { subject: string; body: string; placementId?: string | null },
) {
  const seat = await seatOf(actor);
  if (seat.orgRole === "viewer") fail(403, "A viewer cannot write to the college.");
  const bad = R.threadProblem(i);
  if (bad) fail(400, bad);
  if (i.placementId) {
    const ok = await placementIdsFor(actor, seat);
    if (!ok.includes(i.placementId)) fail(403, "That trainee is not assigned to you.");
  }
  const now = new Date();
  const n =
    (await prisma.b6Thread.count({
      where: { createdAt: { gte: new Date(Date.UTC(now.getUTCFullYear(), 0, 1)) } },
    })) + 1;
  const t = await prisma.b6Thread.create({
    data: {
      code: R.threadCode(n, now),
      subject: i.subject.trim(),
      employerId: seat.employerId,
      placementId: i.placementId ?? null,
      createdById: actor.id,
    },
  });
  await prisma.b6ThreadMessage.create({
    data: { threadId: t.id, authorId: actor.id, side: "employer", body: i.body.trim() },
  });
  const desk = await prisma.user.findMany({
    where: { role: { in: ["ATTACHMENT_OFFICER", "CAREER_OFFICER"] }, isActive: true },
    select: { id: true },
    take: 10,
  });
  await notify(
    desk.map((u) => u.id),
    `Employer message: ${t.subject}`,
    `${seat.employerName} wrote to the college.`,
  );
  return { id: t.id, code: t.code };
}
export async function employerPost(actor: Actor, id: string, body: string) {
  const t = await loadThread(id);
  const seat = await mayUseThread(actor, t);
  if (seat.orgRole === "viewer") fail(403, "A viewer cannot write to the college.");
  if (t.status !== "open") fail(409, "This conversation is closed. Start a new one.");
  const bad = R.messageProblem(body);
  if (bad) fail(400, bad);
  await prisma.$transaction([
    prisma.b6ThreadMessage.create({
      data: { threadId: id, authorId: actor.id, side: "employer", body: body.trim() },
    }),
    prisma.b6Thread.update({ where: { id }, data: { lastMessageAt: new Date() } }),
  ]);
  const desk = await prisma.user.findMany({
    where: { role: { in: ["ATTACHMENT_OFFICER", "CAREER_OFFICER"] }, isActive: true },
    select: { id: true },
    take: 10,
  });
  await notify(
    desk.map((u) => u.id),
    `Employer replied: ${t.subject}`,
    `${seat.employerName} replied.`,
  );
  return { ok: true };
}
