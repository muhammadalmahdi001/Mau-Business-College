// B2 APP-013 — close an application, tell the applicant, and flag records for retention review. Never deletes.
import { prisma } from "./prisma.js";
import {
  ownedApplication,
  staffApplication,
  logEvent,
  messageApplicant,
  fail,
  audit,
  staffNames,
  type Actor,
} from "./adm-common.js";
import {
  closureProblem,
  retainUntil,
  RETENTION_MONTHS,
  noticeText,
  purgeReviewDue,
} from "./application-closure-rules.js";

export async function closeApplication(
  actor: Actor,
  applicationId: string,
  input: { kind: string; reason: string },
  opts: { skipAuth?: boolean } = {},
) {
  const app =
    opts.skipAuth || actor.role !== "APPLICANT"
      ? await staffApplication(applicationId)
      : await ownedApplication(actor.id, applicationId);
  const existing = await prisma.admClosure.findUnique({ where: { applicationId } });
  const bad = closureProblem({
    kind: input.kind,
    reason: input.reason,
    alreadyClosed: !!existing,
    status: app.status,
    actorIsApplicant: actor.role === "APPLICANT" && !opts.skipAuth,
  });
  if (bad) fail(409, bad);
  const months = RETENTION_MONTHS[input.kind] ?? 12;
  const now = new Date();
  const until = retainUntil(now, months);
  const closure = await prisma.admClosure.create({
    data: {
      applicationId,
      kind: input.kind,
      reason: input.reason.trim(),
      closedById: actor.id,
      retentionMonths: months,
      retainUntil: until,
      closedAt: now,
    },
  });
  // A live offer cannot outlive the application.
  await prisma.admOffer.updateMany({
    where: { applicationId, status: "issued" },
    data: { status: "withdrawn", withdrawnReason: "Application closed" },
  });
  await prisma.admInfoRequest.updateMany({
    where: { applicationId, status: "open" },
    data: { status: "cancelled", closedAt: now },
  });
  const notice = noticeText(input.kind, until, months);
  await messageApplicant(app, "status_updates", notice.subject, notice.body, {
    templateKey: "closure",
    sentById: actor.id === "system" ? undefined : actor.id,
  });
  await prisma.admClosure.update({ where: { id: closure.id }, data: { noticeSentAt: new Date() } });
  await logEvent(applicationId, "closed", "Application closed", {
    detail: input.reason,
    actor: actor.id === "system" ? undefined : actor,
  });
  await audit(actor, "CLOSE", applicationId, { kind: input.kind });
  return closure;
}

export async function closureFor(applicationId: string) {
  return prisma.admClosure.findUnique({ where: { applicationId } });
}

export async function retentionDesk(now = new Date()) {
  const rows = await prisma.admClosure.findMany({ orderBy: { retainUntil: "asc" }, take: 300 });
  const apps = await prisma.application.findMany({
    where: { id: { in: rows.map((r) => r.applicationId) } },
    select: { id: true, refNumber: true, fullName: true },
  });
  const by = new Map(apps.map((a) => [a.id, a]));
  const names = await staffNames(rows.map((r) => r.purgeReviewedById));
  return rows.map((r) => ({
    id: r.id,
    applicationId: r.applicationId,
    refNumber: by.get(r.applicationId)?.refNumber ?? "",
    applicant: by.get(r.applicationId)?.fullName ?? "",
    kind: r.kind,
    reason: r.reason,
    closedAt: r.closedAt,
    retainUntil: r.retainUntil,
    retentionMonths: r.retentionMonths,
    reviewDue: purgeReviewDue(r, now),
    purgeReviewedAt: r.purgeReviewedAt,
    reviewedBy: r.purgeReviewedById ? (names.get(r.purgeReviewedById) ?? "") : null,
  }));
}

export async function markPurgeReviewed(actor: Actor, closureId: string) {
  const c = await prisma.admClosure.findUnique({ where: { id: closureId } });
  if (!c) fail(404, "Closure not found.");
  if (!purgeReviewDue(c, new Date())) fail(409, "This record is not due for retention review.");
  await prisma.admClosure.update({
    where: { id: closureId },
    data: { purgeReviewedAt: new Date(), purgeReviewedById: actor.id },
  });
  await audit(actor, "PURGE_REVIEWED", c.applicationId, { closureId });
  return { ok: true };
}

export async function myClosure(userId: string, applicationId: string) {
  await ownedApplication(userId, applicationId);
  const c = await closureFor(applicationId);
  return c
    ? {
        kind: c.kind,
        reason: c.reason,
        closedAt: c.closedAt,
        retainUntil: c.retainUntil,
        retentionMonths: c.retentionMonths,
      }
    : null;
}
