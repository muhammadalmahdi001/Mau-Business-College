// B2 APP-012 — applicant support desk with a first-response target.
import { prisma } from "./prisma.js";
import { fail, staffNames, myApplications, type Actor } from "./adm-common.js";
import {
  SUPPORT_CATEGORIES,
  newRequestProblem,
  replyProblem,
  slaState,
  statusAfterMessage,
} from "./applicant-support-rules.js";

export const categories = () => SUPPORT_CATEGORIES;

export async function openRequest(
  userId: string,
  input: { category: string; subject: string; body: string; applicationId?: string },
) {
  const bad = newRequestProblem(input.category, input.subject, input.body);
  if (bad) fail(400, bad);
  if (input.applicationId) {
    const mine = await myApplications(userId);
    if (!mine.some((a) => a.id === input.applicationId)) fail(404, "Application not found.");
  }
  return prisma.admSupportRequest.create({
    data: {
      userId,
      applicationId: input.applicationId ?? null,
      category: input.category,
      subject: input.subject.trim(),
      messages: { create: { authorId: userId, authorRole: "APPLICANT", body: input.body.trim() } },
    },
  });
}

export async function myRequests(userId: string) {
  const rows = await prisma.admSupportRequest.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });
  return rows.map((r) => ({
    id: r.id,
    subject: r.subject,
    category: r.category,
    status: r.status,
    createdAt: r.createdAt,
    messages: r.messages.map((m) => ({
      id: m.id,
      fromStaff: m.authorRole !== "APPLICANT",
      body: m.body,
      at: m.createdAt,
    })),
  }));
}

async function postMessage(requestId: string, actor: Actor, body: string, fromStaff: boolean) {
  const r = await prisma.admSupportRequest.findUnique({ where: { id: requestId } });
  if (!r) fail(404, "Request not found.");
  if (!fromStaff && r.userId !== actor.id) fail(404, "Request not found.");
  const bad = replyProblem(r.status, body);
  if (bad) fail(409, bad);
  const first = fromStaff && !r.firstResponseAt;
  await prisma.admSupportMessage.create({
    data: { requestId, authorId: actor.id, authorRole: actor.role, body: body.trim() },
  });
  await prisma.admSupportRequest.update({
    where: { id: requestId },
    data: {
      status: statusAfterMessage(fromStaff, first),
      firstResponseAt: first ? new Date() : r.firstResponseAt,
      assignedToId: fromStaff ? (r.assignedToId ?? actor.id) : r.assignedToId,
    },
  });
  if (fromStaff)
    await prisma.notification
      .create({
        data: {
          userId: r.userId,
          channel: "in_app",
          title: `Reply to: ${r.subject}`,
          body: body.trim().slice(0, 200),
          sentAt: new Date(),
        },
      })
      .catch(() => null);
  return { ok: true };
}

export const applicantReply = (userId: string, requestId: string, body: string) =>
  postMessage(requestId, { id: userId, role: "APPLICANT" }, body, false);
export const staffReply = (actor: Actor, requestId: string, body: string) =>
  postMessage(requestId, actor, body, true);

export async function closeRequest(actor: Actor, requestId: string) {
  const r = await prisma.admSupportRequest.findUnique({ where: { id: requestId } });
  if (!r) fail(404, "Request not found.");
  const isOwner = r.userId === actor.id;
  if (!isOwner && actor.role === "APPLICANT") fail(404, "Request not found.");
  await prisma.admSupportRequest.update({
    where: { id: requestId },
    data: { status: "closed", closedAt: new Date() },
  });
  return { ok: true };
}

export async function supportDesk(now = new Date()) {
  const rows = await prisma.admSupportRequest.findMany({
    where: { status: { not: "closed" } },
    orderBy: { createdAt: "asc" },
    take: 200,
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });
  const users = await prisma.user.findMany({
    where: { id: { in: rows.map((r) => r.userId) } },
    select: { id: true, email: true },
  });
  const email = new Map(users.map((u) => [u.id, u.email]));
  const names = await staffNames(rows.map((r) => r.assignedToId));
  return rows.map((r) => ({
    id: r.id,
    subject: r.subject,
    category: r.category,
    status: r.status,
    applicant: email.get(r.userId) ?? "",
    assignedTo: r.assignedToId ? (names.get(r.assignedToId) ?? "") : null,
    createdAt: r.createdAt,
    sla: slaState({
      createdAt: r.createdAt,
      firstResponseAt: r.firstResponseAt,
      status: r.status,
      now,
    }),
    messages: r.messages.map((m) => ({
      id: m.id,
      fromStaff: m.authorRole !== "APPLICANT",
      body: m.body,
      at: m.createdAt,
    })),
  }));
}
