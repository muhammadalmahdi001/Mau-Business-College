// B2 APP-009 — the applicant's inbox for everything admissions has sent, plus staff compose.
import { prisma } from "./prisma.js";
import {
  ownedApplication,
  staffApplication,
  messageApplicant,
  fail,
  staffNames,
  logEvent,
  type Actor,
} from "./adm-common.js";

export async function inbox(userId: string, applicationId: string) {
  await ownedApplication(userId, applicationId);
  const rows = await prisma.admMessage.findMany({
    where: { applicationId },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return rows.map((m) => ({
    id: m.id,
    direction: m.direction,
    subject: m.subject,
    body: m.body,
    createdAt: m.createdAt,
    read: m.direction === "inbound" || !!m.readAt,
  }));
}

export async function markRead(userId: string, messageId: string) {
  const m = await prisma.admMessage.findUnique({ where: { id: messageId } });
  if (!m) fail(404, "Message not found.");
  await ownedApplication(userId, m.applicationId);
  if (!m.readAt)
    await prisma.admMessage.update({ where: { id: messageId }, data: { readAt: new Date() } });
  return { ok: true };
}

export async function replyToAdmissions(
  userId: string,
  applicationId: string,
  subject: string,
  body: string,
) {
  await ownedApplication(userId, applicationId);
  if (body.trim().length < 2) fail(400, "Type your message.");
  const m = await prisma.admMessage.create({
    data: {
      applicationId,
      direction: "inbound",
      channel: "portal",
      subject: subject.trim() || "Message from applicant",
      body: body.trim(),
      sentById: userId,
    },
  });
  await logEvent(applicationId, "applicant_message", "You sent a message", { visible: false });
  return { id: m.id };
}

export async function staffThread(applicationId: string) {
  await staffApplication(applicationId);
  const rows = await prisma.admMessage.findMany({
    where: { applicationId },
    orderBy: { createdAt: "asc" },
    take: 300,
  });
  const names = await staffNames(rows.map((r) => r.sentById));
  return rows.map((m) => ({
    id: m.id,
    direction: m.direction,
    subject: m.subject,
    body: m.body,
    createdAt: m.createdAt,
    deliveredVia: m.deliveredVia,
    readAt: m.readAt,
    from:
      m.direction === "inbound"
        ? "Applicant"
        : m.sentById
          ? (names.get(m.sentById) ?? "Staff")
          : "System",
  }));
}

export async function staffSend(
  actor: Actor,
  applicationId: string,
  subject: string,
  body: string,
) {
  const app = await staffApplication(applicationId);
  if (subject.trim().length < 3 || body.trim().length < 5)
    fail(400, "Write a subject and a message.");
  const channels = await messageApplicant(app, "status_updates", subject.trim(), body.trim(), {
    templateKey: "manual",
    sentById: actor.id,
  });
  return { channels };
}

export async function unansweredInbound() {
  const inbound = await prisma.admMessage.findMany({
    where: { direction: "inbound" },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const out = [];
  for (const m of inbound) {
    const later = await prisma.admMessage.count({
      where: {
        applicationId: m.applicationId,
        direction: "outbound",
        createdAt: { gt: m.createdAt },
      },
    });
    if (later === 0) out.push(m);
  }
  const apps = await prisma.application.findMany({
    where: { id: { in: out.map((m) => m.applicationId) } },
    select: { id: true, refNumber: true, fullName: true },
  });
  const by = new Map(apps.map((a) => [a.id, a]));
  return out.map((m) => ({
    id: m.id,
    applicationId: m.applicationId,
    refNumber: by.get(m.applicationId)?.refNumber ?? "",
    applicant: by.get(m.applicationId)?.fullName ?? "",
    subject: m.subject,
    body: m.body,
    createdAt: m.createdAt,
  }));
}
