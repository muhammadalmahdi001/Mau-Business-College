// B2 ADS-006 (staff raises/reviews) and APP-005 (applicant answers) — missing-information requests.
import { prisma } from "./prisma.js";
import {
  ownedApplication,
  staffApplication,
  logEvent,
  messageApplicant,
  fail,
  audit,
  applicantUserId,
  staffNames,
  type Actor,
} from "./adm-common.js";
import {
  validateNewRequest,
  answerProblem,
  requestStatusFromItems,
  canClose,
  reminderDue,
  isOverdueRequest,
} from "./info-request-rules.js";

export async function raiseRequest(
  actor: Actor,
  applicationId: string,
  input: {
    note?: string;
    dueAt?: string;
    items: { kind: string; label: string; detail?: string }[];
  },
) {
  const app = await staffApplication(applicationId);
  const dueAt = input.dueAt ? new Date(input.dueAt) : null;
  const bad = validateNewRequest(input.items, dueAt, new Date());
  if (bad) fail(400, bad);
  const req = await prisma.admInfoRequest.create({
    data: {
      applicationId,
      raisedById: actor.id,
      note: input.note?.trim() || null,
      dueAt,
      items: {
        create: input.items.map((i) => ({
          kind: i.kind,
          label: i.label.trim(),
          detail: i.detail?.trim() || null,
        })),
      },
    },
    include: { items: true },
  });
  await logEvent(applicationId, "info_requested", "We need more information from you", {
    detail: input.items.map((i) => i.label).join("; "),
    actor,
  });
  await messageApplicant(
    app,
    "status_updates",
    "We need more information",
    `Please reply in your applicant portal${dueAt ? ` by ${dueAt.toDateString()}` : ""}: ${input.items.map((i) => i.label).join("; ")}.`,
    { templateKey: "info_request", sentById: actor.id },
  );
  await audit(actor, "INFO_REQUEST", applicationId, { requestId: req.id, items: req.items.length });
  return req;
}

const shape = (
  r: Awaited<
    ReturnType<typeof prisma.admInfoRequest.findMany<{ include: { items: true } }>>
  >[number],
  now: Date,
) => ({
  id: r.id,
  applicationId: r.applicationId,
  note: r.note,
  dueAt: r.dueAt,
  status: r.status,
  overdue: isOverdueRequest(r.status, r.dueAt, now),
  createdAt: r.createdAt,
  items: r.items.map((i) => ({
    id: i.id,
    kind: i.kind,
    label: i.label,
    detail: i.detail,
    status: i.status,
    response: i.response,
    responseDocumentId: i.responseDocumentId,
    answeredAt: i.answeredAt,
    reviewNote: i.reviewNote,
  })),
});

export async function myRequests(userId: string, applicationId: string) {
  await ownedApplication(userId, applicationId);
  const rows = await prisma.admInfoRequest.findMany({
    where: { applicationId, status: { not: "cancelled" } },
    include: { items: true },
    orderBy: { createdAt: "desc" },
  });
  const now = new Date();
  return rows.map((r) => shape(r, now));
}

export async function answerItem(
  userId: string,
  itemId: string,
  input: { response?: string; documentId?: string },
) {
  const item = await prisma.admInfoRequestItem.findUnique({
    where: { id: itemId },
    include: { request: true },
  });
  if (!item) fail(404, "Request item not found.");
  const app = await ownedApplication(userId, item.request.applicationId);
  if (item.request.status !== "open") fail(409, "This request is no longer open.");
  const bad = answerProblem(item, input);
  if (bad) fail(400, bad);
  if (input.documentId) {
    const doc = await prisma.document.findUnique({
      where: { id: input.documentId },
      select: { applicationId: true },
    });
    if (doc?.applicationId !== app.id)
      fail(400, "That document does not belong to your application.");
  }
  await prisma.admInfoRequestItem.update({
    where: { id: itemId },
    data: {
      status: "answered",
      response: input.response?.trim() ?? null,
      responseDocumentId: input.documentId ?? null,
      answeredAt: new Date(),
    },
  });
  await logEvent(app.id, "info_answered", "You replied to a request", { detail: item.label });
  return { ok: true };
}

export async function staffRequests(applicationId: string) {
  await staffApplication(applicationId);
  const rows = await prisma.admInfoRequest.findMany({
    where: { applicationId },
    include: { items: true },
    orderBy: { createdAt: "desc" },
  });
  const names = await staffNames(rows.map((r) => r.raisedById));
  const now = new Date();
  return rows.map((r) => ({ ...shape(r, now), raisedBy: names.get(r.raisedById) ?? "Staff" }));
}

export async function reviewItem(
  actor: Actor,
  itemId: string,
  input: { accept: boolean; note?: string },
) {
  const item = await prisma.admInfoRequestItem.findUnique({
    where: { id: itemId },
    include: { request: true },
  });
  if (!item) fail(404, "Request item not found.");
  if (item.status !== "answered") fail(409, "Only an answered item can be reviewed.");
  if (!input.accept && (input.note ?? "").trim().length < 5)
    fail(400, "Tell the applicant what is still missing.");
  await prisma.admInfoRequestItem.update({
    where: { id: itemId },
    data: {
      status: input.accept ? "accepted" : "rejected",
      reviewNote: input.note?.trim() ?? null,
    },
  });
  const app = await staffApplication(item.request.applicationId);
  if (!input.accept) {
    await logEvent(app.id, "info_rejected", "More detail needed", {
      detail: `${item.label}: ${input.note}`,
      actor,
    });
    await messageApplicant(
      app,
      "status_updates",
      "We need a little more",
      `About "${item.label}": ${input.note}`,
      { templateKey: "info_again", sentById: actor.id },
    );
  }
  const items = await prisma.admInfoRequestItem.findMany({
    where: { requestId: item.requestId },
    select: { status: true, kind: true },
  });
  const next = requestStatusFromItems(items);
  if (next === "open" && item.request.status !== "open")
    await prisma.admInfoRequest.update({ where: { id: item.requestId }, data: { status: "open" } });
  return { ok: true };
}

export async function closeRequest(actor: Actor, requestId: string) {
  const req = await prisma.admInfoRequest.findUnique({
    where: { id: requestId },
    include: { items: true },
  });
  if (!req) fail(404, "Request not found.");
  if (req.status === "closed" || req.status === "cancelled")
    fail(409, "This request is already finished.");
  const bad = canClose(req.items);
  if (bad) fail(409, bad);
  await prisma.admInfoRequest.update({
    where: { id: requestId },
    data: { status: "closed", closedAt: new Date(), closedById: actor.id },
  });
  await logEvent(req.applicationId, "info_closed", "Your information request is complete", {
    actor,
  });
  return { ok: true };
}

export async function cancelRequest(actor: Actor, requestId: string, reason: string) {
  if (reason.trim().length < 5) fail(400, "Say why the request is being cancelled.");
  const req = await prisma.admInfoRequest.findUnique({ where: { id: requestId } });
  if (!req || req.status === "closed") fail(409, "This request cannot be cancelled.");
  await prisma.admInfoRequest.update({
    where: { id: requestId },
    data: {
      status: "cancelled",
      closedAt: new Date(),
      closedById: actor.id,
      note: `${req.note ?? ""}\nCancelled: ${reason}`.trim(),
    },
  });
  return { ok: true };
}

/** Staff worklist: open requests across applicants, oldest due first. */
export async function openRequestsDesk() {
  const rows = await prisma.admInfoRequest.findMany({
    where: { status: { in: ["open", "answered"] } },
    include: { items: true },
    orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }],
    take: 200,
  });
  const apps = await prisma.application.findMany({
    where: { id: { in: rows.map((r) => r.applicationId) } },
    select: { id: true, refNumber: true, fullName: true },
  });
  const by = new Map(apps.map((a) => [a.id, a]));
  const now = new Date();
  return rows.map((r) => ({
    ...shape(r, now),
    refNumber: by.get(r.applicationId)?.refNumber ?? "",
    applicant: by.get(r.applicationId)?.fullName ?? "",
  }));
}

/** Job: remind applicants of requests due soon. Returns how many were reminded. */
export async function sendDueReminders(now = new Date()): Promise<number> {
  const open = await prisma.admInfoRequest.findMany({
    where: { status: "open", dueAt: { not: null } },
  });
  let n = 0;
  for (const r of open) {
    if (!reminderDue({ status: r.status, dueAt: r.dueAt, lastReminderAt: r.lastReminderAt, now }))
      continue;
    const app = await prisma.application.findUnique({ where: { id: r.applicationId } });
    if (!app) continue;
    await messageApplicant(
      app,
      "reminders",
      "Reminder: information still needed",
      `We are still waiting for information on your application ${app.refNumber}${r.dueAt ? ` (due ${r.dueAt.toDateString()})` : ""}.`,
      { templateKey: "info_reminder", direction: "system" },
    );
    await prisma.admInfoRequest.update({ where: { id: r.id }, data: { lastReminderAt: now } });
    n += 1;
  }
  return n;
}
export { applicantUserId };
