// A16 (SUP002–SUP015) — database side of the helpdesk: raising a ticket with its category and routing, the reply
// thread, status/priority/assignment changes with their history, and the response-time report.
import { prisma } from "./prisma.js";
import {
  composeTicket,
  studentPriority,
  studentTicketView,
  tooManyOpen,
  MAX_OPEN_TICKETS,
} from "./learning-support.js";
import {
  ASSIGNABLE_ROLES,
  CATEGORY_OWNER_ROLE,
  categoryOf,
  messageProblem,
  pickAssignee,
  responseSla,
  responseTimeReport,
  staffTicketFilter,
  statusChangeProblem,
  type SupportCategory,
} from "./support-rules.js";

export class SupportError extends Error {
  constructor(
    message: string,
    public status = 400,
    public code?: string,
  ) {
    super(message);
  }
}
type Actor = { id: string; role: string };
const OPEN = ["open", "in_progress", "escalated"];

/** The least-loaded active staff member who normally answers this kind of ticket, or null when nobody holds that role. */
export async function suggestAssignee(category: SupportCategory): Promise<string | null> {
  const staff = await prisma.user.findMany({
    where: { role: CATEGORY_OWNER_ROLE[category] as never, isActive: true },
    select: { id: true },
    take: 200,
  });
  if (!staff.length) return null;
  const load = await prisma.helpdeskTicket.groupBy({
    by: ["assignedToId"],
    where: { assignedToId: { in: staff.map((s) => s.id) }, status: { in: OPEN } },
    _count: { _all: true },
  });
  const open = new Map(load.map((l) => [l.assignedToId, l._count._all]));
  return pickAssignee(staff.map((s) => ({ id: s.id, open: open.get(s.id) ?? 0 })));
}

export async function createTicket(
  user: Actor,
  input: {
    subject: string;
    body: string;
    priority?: string;
    category?: SupportCategory;
    courseId?: string;
  },
) {
  const student = await prisma.student.findUnique({
    where: { userId: user.id },
    select: { id: true },
  });
  let courseTitle: string | null = null;
  if (input.courseId) {
    const { loadStudentCourseScope } = await import("./student-course-scope-db.js");
    const scope = student ? await loadStudentCourseScope(student.id) : [];
    const hit = scope.find((c) => c.courseId === input.courseId);
    if (!hit) throw new SupportError("Choose one of your own courses.", 400);
    courseTitle = hit.title;
  }
  const open = await prisma.helpdeskTicket.count({
    where: { raisedById: user.id, status: { in: OPEN } },
  });
  if (tooManyOpen(open))
    throw new SupportError(
      `You already have ${MAX_OPEN_TICKETS} open tickets. Wait for a reply or add details to an existing one.`,
      429,
    );

  const composed = composeTicket({
    category: input.category,
    subject: input.subject,
    body: input.body,
    courseTitle,
  });
  const routed = await routeSupport({
    category: composed.category,
    subject: composed.subject,
    body: composed.body,
  }).catch(() => ({ assigneeId: null, boost: false })); // A37 SUP005: routing rules first, then the old category owner
  const assignedToId = routed.assigneeId ?? (await suggestAssignee(composed.category));
  const ticket = await prisma.helpdeskTicket.create({
    data: {
      raisedById: user.id,
      studentId: student?.id,
      subject: composed.subject,
      body: composed.body,
      category: composed.category,
      courseId: input.courseId ?? null,
      priority:
        routed.boost && studentPriority(input.priority) === "normal"
          ? "high"
          : studentPriority(input.priority),
      assignedToId,
      events: {
        create: [
          { actorId: user.id, type: "created", toValue: composed.category },
          ...(assignedToId ? [{ actorId: user.id, type: "assigned", toValue: assignedToId }] : []),
        ],
      },
    },
    select: {
      id: true,
      subject: true,
      status: true,
      priority: true,
      createdAt: true,
      resolvedAt: true,
      rating: true,
    },
  });
  void scanDuplicates(ticket.id).catch(() => undefined); // A37 SUP028: flag probable duplicates for staff
  return studentTicketView(ticket);
}

async function loadForStaff(actor: Actor, id: string) {
  const filter = staffTicketFilter(actor.role, actor.id);
  const ticket = await prisma.helpdeskTicket.findFirst({ where: { id, ...(filter ?? {}) } });
  if (!ticket) throw new SupportError("Ticket not found.", 404, "NOT_FOUND");
  const priv = await privacyOf(ticket.id); // A37 SUP029: confidential tickets are visible only to the people the privacy rules name
  if (
    !canViewTicket(
      { role: actor.role, userId: actor.id },
      { raisedById: ticket.raisedById, assignedToId: ticket.assignedToId, ...priv },
    )
  )
    throw new SupportError("Ticket not found.", 404, "NOT_FOUND");
  return ticket;
}

import { loadSlaTargets } from "./support-workflow-service.js"; // A31 SUP014
import { route as routeSupport } from "./support-routing-service.js"; // A37 SUP005
import { scan as scanDuplicates } from "./duplicate-ticket-service.js"; // A37 SUP028
import { hiddenFrom, privacyOf } from "./ticket-access-37.js"; // A37 SUP029
import { canViewTicket } from "./a37-sup-rules.js";
import { onTicketClosed, onTicketReopened } from "./attachment-retention-service.js"; // A37 SUP034
export async function listForStaff(
  actor: Actor,
  q: {
    status?: string;
    priority?: string;
    category?: string;
    assignedToId?: string;
    mine?: boolean;
  },
) {
  const filter = staffTicketFilter(actor.role, actor.id);
  const rows = await prisma.helpdeskTicket.findMany({
    where: {
      ...(filter ?? {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.priority ? { priority: q.priority } : {}),
      ...(q.category ? { category: q.category } : {}),
      ...(q.mine
        ? { assignedToId: actor.id }
        : q.assignedToId
          ? { assignedToId: q.assignedToId }
          : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 300,
    include: { student: { select: { fullName: true, studentNumber: true } } },
  });
  const now = new Date();
  await loadSlaTargets(); // A31 SUP014
  const hide = await hiddenFrom(actor); // A37 SUP029
  return rows
    .filter((t) => !hide.has(t.id))
    .map((t) => ({ ...t, category: categoryOf(t), sla: responseSla(t, now) }));
}

export async function getThread(actor: Actor, id: string) {
  const ticket = await loadForStaff(actor, id);
  const [messages, events] = await Promise.all([
    prisma.ticketMessage.findMany({ where: { ticketId: id }, orderBy: { createdAt: "asc" } }),
    prisma.ticketEvent.findMany({ where: { ticketId: id }, orderBy: { createdAt: "asc" } }),
  ]);
  await loadSlaTargets(); // A31 SUP014
  return {
    ticket: { ...ticket, category: categoryOf(ticket), sla: responseSla(ticket) },
    messages,
    events,
  };
}

/** The student's own view of a thread: no internal notes, no staff ids. */
export async function getOwnThread(userId: string, id: string) {
  const ticket = await prisma.helpdeskTicket.findFirst({ where: { id, raisedById: userId } });
  if (!ticket) throw new SupportError("Ticket not found.", 404, "NOT_FOUND");
  const messages = await prisma.ticketMessage.findMany({
    where: { ticketId: id, internal: false },
    orderBy: { createdAt: "asc" },
    select: { id: true, authorRole: true, body: true, createdAt: true },
  });
  return {
    ticket: {
      ...studentTicketView(ticket),
      body: ticket.body,
      resolutionNote: ticket.status === "resolved" ? ticket.resolutionNote : null,
    },
    messages: messages.map((m) => ({
      id: m.id,
      fromStaff: m.authorRole !== "STUDENT",
      body: m.body,
      createdAt: m.createdAt,
    })),
  };
}

/** Staff reply (or internal note). The first non-internal staff reply stamps firstResponseAt and moves an open ticket on. */
export async function staffReply(actor: Actor, id: string, body: string, internal = false) {
  const problem = messageProblem(body);
  if (problem) throw new SupportError(problem, 400);
  const ticket = await loadForStaff(actor, id);
  if (ticket.status === "resolved")
    throw new SupportError("Reopen the ticket before replying to it.", 409, "RESOLVED");
  const first = !internal && !ticket.firstResponseAt;
  const [message] = await prisma.$transaction([
    prisma.ticketMessage.create({
      data: {
        ticketId: id,
        authorId: actor.id,
        authorRole: actor.role,
        body: body.trim(),
        internal,
      },
    }),
    prisma.helpdeskTicket.update({
      where: { id },
      data: {
        ...(first ? { firstResponseAt: new Date(), firstResponseById: actor.id } : {}),
        ...(!internal && ticket.status === "open" ? { status: "in_progress" } : {}),
      },
    }),
    prisma.ticketEvent.create({
      data: {
        ticketId: id,
        actorId: actor.id,
        type: "reply",
        toValue: internal ? "internal" : "public",
      },
    }),
  ]);
  if (!internal)
    await notifyRaiser(
      ticket.raisedById,
      "Reply to your support request",
      `Support replied to "${ticket.subject.slice(0, 80)}". Open Support to read it.`,
    );
  return message;
}

/** The person who raised the ticket adds to it; replying to a resolved ticket reopens it. */
export async function raiserReply(userId: string, id: string, body: string) {
  const problem = messageProblem(body);
  if (problem) throw new SupportError(problem, 400);
  const ticket = await prisma.helpdeskTicket.findFirst({ where: { id, raisedById: userId } });
  if (!ticket) throw new SupportError("Ticket not found.", 404, "NOT_FOUND");
  const reopen = ticket.status === "resolved";
  if (reopen && ticket.resolvedAt && Date.now() - ticket.resolvedAt.getTime() > 14 * 86_400_000)
    throw new SupportError(
      "This ticket was closed more than 14 days ago. Please raise a new one.",
      409,
      "TOO_OLD",
    );
  if (
    reopen &&
    (await prisma.ticketEvent.count({ where: { ticketId: id, type: "reopened" } })) >= 2
  )
    throw new SupportError(
      "This ticket has been reopened twice already. Please raise a new request.",
      409,
      "REOPEN_LIMIT",
    ); // A31 SUP013
  const writes = [
    prisma.ticketMessage.create({
      data: { ticketId: id, authorId: userId, authorRole: "STUDENT", body: body.trim() },
    }),
    ...(reopen
      ? [
          prisma.helpdeskTicket.update({
            where: { id },
            data: { status: "open", resolvedAt: null, resolvedById: null },
          }),
          prisma.ticketEvent.create({
            data: {
              ticketId: id,
              actorId: userId,
              type: "status",
              fromValue: "resolved",
              toValue: "open",
            },
          }),
          prisma.ticketEvent.create({
            data: {
              ticketId: id,
              actorId: userId,
              type: "reopened",
              fromValue: "resolved",
              toValue: "open",
            },
          }), // A31 SUP013
        ]
      : []),
    prisma.ticketEvent.create({
      data: { ticketId: id, actorId: userId, type: "reply", toValue: "public" },
    }),
  ];
  const [message] = await prisma.$transaction(writes as never);
  if (reopen) void onTicketReopened(id).catch(() => undefined); // A37 SUP034: retention clock stops
  return message;
}

export async function updateTicket(
  actor: Actor,
  id: string,
  input: {
    status?: string;
    priority?: string;
    assignedToId?: string | null;
    resolutionNote?: string;
  },
) {
  const ticket = await loadForStaff(actor, id);
  const events: { type: string; fromValue: string | null; toValue: string | null }[] = [];
  const data: Record<string, unknown> = {};

  if (input.status && input.status !== ticket.status) {
    const problem = statusChangeProblem(ticket.status, input.status, input.resolutionNote);
    if (problem) throw new SupportError(problem.message, problem.status);
    data.status = input.status;
    if (input.status === "resolved") {
      data.resolvedAt = new Date();
      data.resolvedById = actor.id;
      data.resolutionNote = input.resolutionNote!.trim();
    } else if (ticket.status === "resolved") {
      data.resolvedAt = null;
      data.resolvedById = null;
    } // KFEAT-089: reopening clears the clock
    events.push({ type: "status", fromValue: ticket.status, toValue: input.status });
  }
  if (input.priority && input.priority !== ticket.priority) {
    data.priority = input.priority;
    events.push({ type: "priority", fromValue: ticket.priority, toValue: input.priority });
  }
  if (input.assignedToId !== undefined && input.assignedToId !== ticket.assignedToId) {
    if (input.assignedToId) {
      const staff = await prisma.user.findFirst({
        where: {
          id: input.assignedToId,
          isActive: true,
          role: { in: [...ASSIGNABLE_ROLES] as never },
        },
        select: { id: true },
      });
      if (!staff) throw new SupportError("That user cannot be assigned tickets.", 400);
    }
    data.assignedToId = input.assignedToId;
    events.push({ type: "assigned", fromValue: ticket.assignedToId, toValue: input.assignedToId });
  }
  if (!events.length) return ticket;
  const [updated] = await prisma.$transaction([
    prisma.helpdeskTicket.update({ where: { id }, data }),
    ...events.map((e) =>
      prisma.ticketEvent.create({ data: { ticketId: id, actorId: actor.id, ...e } }),
    ),
  ]);
  if (data.status === "resolved")
    void onTicketClosed(id).catch(() => undefined); // A37 SUP034
  else if (ticket.status === "resolved" && data.status)
    void onTicketReopened(id).catch(() => undefined);
  if (data.status === "resolved")
    await notifyRaiser(
      ticket.raisedById,
      "Your support request was resolved",
      `"${ticket.subject.slice(0, 80)}" is resolved. You can rate the answer in Support.`,
    );
  return updated;
}

export async function assignableStaff() {
  return prisma.user.findMany({
    where: { isActive: true, role: { in: [...ASSIGNABLE_ROLES] as never } },
    select: { id: true, email: true, role: true },
    orderBy: { email: "asc" },
    take: 300,
  });
}

/** SUP015 — first-response time report over a window of days (default 90). */
export async function responseTimes(actor: Actor, days = 90) {
  const since = new Date(Date.now() - days * 86_400_000);
  const filter = staffTicketFilter(actor.role, actor.id);
  const rows = await prisma.helpdeskTicket.findMany({
    where: { createdAt: { gte: since }, ...(filter ?? {}) },
    select: {
      subject: true,
      category: true,
      priority: true,
      status: true,
      createdAt: true,
      firstResponseAt: true,
      resolvedAt: true,
    },
    take: 20000,
  });
  await loadSlaTargets(); // A31 SUP014
  return { days, ...responseTimeReport(rows.map((r) => ({ ...r, category: categoryOf(r) }))) };
}

async function notifyRaiser(userId: string, title: string, body: string) {
  await prisma.notification
    .create({ data: { userId, channel: "in_app", title, body } })
    .catch(() => undefined);
}
