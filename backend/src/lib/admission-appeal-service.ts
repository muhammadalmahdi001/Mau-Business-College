// B2 ADS-019 (staff review) and the applicant's right to appeal.
import { prisma } from "./prisma.js";
import {
  ownedApplication,
  staffApplication,
  logEvent,
  messageApplicant,
  fail,
  audit,
  isClosed,
  staffNames,
  type Actor,
} from "./adm-common.js";
import {
  fileProblem,
  reviewerProblem,
  transitionProblem,
  windowEnds,
  isOpenAppeal,
} from "./admission-appeal-rules.js";
import { assertCapability } from "./capability-matrix-service.js"; // B3 DIR-027
import { assertNoticeAcknowledged } from "./adm-dp-notice-service.js"; // B3 APP-010

export async function fileAppeal(userId: string, applicationId: string, grounds: string) {
  await assertNoticeAcknowledged(userId); // B3 APP-010
  const app = await ownedApplication(userId, applicationId);
  const prior = await prisma.admAppeal.findMany({
    where: { applicationId },
    select: { status: true },
  });
  const bad = fileProblem({
    status: app.status,
    decidedAt: app.updatedAt,
    now: new Date(),
    hasOpenAppeal: prior.some((a) => isOpenAppeal(a.status)),
    priorAppeals: prior.filter((a) => a.status !== "withdrawn").length,
    grounds,
    closed: !!(await isClosed(applicationId)),
  });
  if (bad) fail(409, bad);
  const appeal = await prisma.admAppeal.create({
    data: {
      applicationId,
      grounds: grounds.trim(),
      decisionStatus: app.status,
      decisionById: app.reviewedById,
      filedById: userId,
      events: { create: { action: "filed", actorId: userId, note: grounds.trim() } },
    },
  });
  await logEvent(applicationId, "appeal_filed", "You appealed the decision");
  const officers = await prisma.user.findMany({
    where: { role: { in: ["REGISTRAR", "PRINCIPAL"] }, isActive: true },
    select: { id: true },
    take: 20,
  });
  for (const o of officers)
    await prisma.notification
      .create({
        data: {
          userId: o.id,
          channel: "in_app",
          title: `New admission appeal: ${app.refNumber}`,
          body: `${app.fullName} appealed a ${app.status.toLowerCase()} decision.`,
          sentAt: new Date(),
        },
      })
      .catch(() => null);
  return appeal;
}

export async function myAppeals(userId: string, applicationId: string) {
  const app = await ownedApplication(userId, applicationId);
  const rows = await prisma.admAppeal.findMany({
    where: { applicationId },
    include: { events: { orderBy: { createdAt: "asc" } } },
    orderBy: { createdAt: "desc" },
  });
  const prior = rows.filter((a) => a.status !== "withdrawn").length;
  const canFile = fileProblem({
    status: app.status,
    decidedAt: app.updatedAt,
    now: new Date(),
    hasOpenAppeal: rows.some((a) => isOpenAppeal(a.status)),
    priorAppeals: prior,
    grounds: "x".repeat(30),
    closed: !!(await isClosed(applicationId)),
  });
  return {
    canFile: canFile === null,
    cannotFileBecause: canFile,
    windowEnds: ["REJECTED", "WAITLISTED"].includes(app.status) ? windowEnds(app.updatedAt) : null,
    appeals: rows.map((a) => ({
      id: a.id,
      status: a.status,
      grounds: a.grounds,
      outcomeNote: a.status === "upheld" || a.status === "dismissed" ? a.outcomeNote : null,
      createdAt: a.createdAt,
      decidedAt: a.decidedAt,
    })),
  };
}

export async function withdrawMyAppeal(userId: string, appealId: string) {
  const a = await prisma.admAppeal.findUnique({ where: { id: appealId } });
  if (!a) fail(404, "Appeal not found.");
  await ownedApplication(userId, a.applicationId);
  const bad = transitionProblem(a.status, "withdrawn", "");
  if (bad) fail(409, bad);
  await prisma.admAppeal.update({
    where: { id: appealId },
    data: {
      status: "withdrawn",
      decidedAt: new Date(),
      events: { create: { action: "withdrawn", actorId: userId } },
    },
  });
  return { ok: true };
}

export async function appealQueue(status?: string) {
  const rows = await prisma.admAppeal.findMany({
    where: status ? { status } : { status: { in: ["filed", "in_review", "referred"] } },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  const apps = await prisma.application.findMany({
    where: { id: { in: rows.map((r) => r.applicationId) } },
    select: { id: true, refNumber: true, fullName: true },
  });
  const by = new Map(apps.map((a) => [a.id, a]));
  const names = await staffNames(rows.map((r) => r.reviewerId));
  return rows.map((r) => ({
    id: r.id,
    applicationId: r.applicationId,
    refNumber: by.get(r.applicationId)?.refNumber ?? "",
    applicant: by.get(r.applicationId)?.fullName ?? "",
    status: r.status,
    decisionStatus: r.decisionStatus,
    createdAt: r.createdAt,
    reviewer: r.reviewerId ? (names.get(r.reviewerId) ?? "") : null,
  }));
}

export async function appealDetail(appealId: string) {
  const a = await prisma.admAppeal.findUnique({
    where: { id: appealId },
    include: { events: { orderBy: { createdAt: "asc" } } },
  });
  if (!a) fail(404, "Appeal not found.");
  const app = await staffApplication(a.applicationId);
  const names = await staffNames([a.decisionById, a.reviewerId, ...a.events.map((e) => e.actorId)]);
  return {
    id: a.id,
    status: a.status,
    grounds: a.grounds,
    decisionStatus: a.decisionStatus,
    decisionNote: app.decisionNote,
    outcomeNote: a.outcomeNote,
    refNumber: app.refNumber,
    applicant: app.fullName,
    programme: app.programme.name,
    originalDecisionBy: a.decisionById ? (names.get(a.decisionById) ?? "") : "Unknown",
    reviewer: a.reviewerId ? (names.get(a.reviewerId) ?? "") : null,
    reviewerId: a.reviewerId,
    events: a.events.map((e) => ({
      id: e.id,
      action: e.action,
      note: e.note,
      by: names.get(e.actorId) ?? "Applicant",
      at: e.createdAt,
    })),
  };
}

export async function moveAppeal(actor: Actor, appealId: string, to: string, note: string) {
  const a = await prisma.admAppeal.findUnique({ where: { id: appealId } });
  if (!a) fail(404, "Appeal not found.");
  const bad =
    transitionProblem(a.status, to, note) ??
    reviewerProblem({ reviewerId: actor.id, decisionById: a.decisionById, filedById: a.filedById });
  if (bad) fail(409, bad);
  const final = ["upheld", "dismissed"].includes(to);
  if (final) await assertCapability(actor, "admissions.appeal.decide"); // B3 DIR-027
  await prisma.admAppeal.update({
    where: { id: appealId },
    data: {
      status: to,
      reviewerId: a.reviewerId ?? actor.id,
      outcomeNote: final || to === "referred" ? note.trim() : a.outcomeNote,
      decidedAt: final ? new Date() : a.decidedAt,
      events: { create: { action: to, actorId: actor.id, note: note.trim() || null } },
    },
  });
  const app = await staffApplication(a.applicationId);
  if (to === "upheld") {
    // An upheld appeal returns the application to review; the admissions officer then decides again.
    await prisma.application.update({ where: { id: app.id }, data: { status: "UNDER_REVIEW" } });
    await logEvent(app.id, "appeal_upheld", "Your appeal was upheld", { detail: note, actor });
    await messageApplicant(
      app,
      "status_updates",
      "Your appeal was upheld",
      `${note} Your application has gone back for a fresh review.`,
      { templateKey: "appeal_upheld", sentById: actor.id },
    );
  } else if (to === "dismissed") {
    await logEvent(app.id, "appeal_dismissed", "Your appeal was not upheld", {
      detail: note,
      actor,
    });
    await messageApplicant(app, "status_updates", "Your appeal outcome", note, {
      templateKey: "appeal_dismissed",
      sentById: actor.id,
    });
  }
  await audit(actor, "APPEAL_MOVE", app.id, { appealId, to });
  return { ok: true };
}
