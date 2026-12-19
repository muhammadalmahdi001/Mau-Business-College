// B2 APP-001 / APP-002 — the applicant's home: every application, where it stands, what to do next.
import { prisma } from "./prisma.js";
import { myApplications, ownedApplication, isClosed } from "./adm-common.js";
import { buildSteps, nextAction } from "./applicant-progress-rules.js";
import { requiredDocuments, documentStatus, countByStatus } from "./applicant-document-rules.js";
import { isOpenAppeal } from "./admission-appeal-rules.js";
import { isExpired } from "./admission-offer-rules.js";

async function progressInputs(
  app: { id: string; status: string; priorLearningClaim: boolean },
  now: Date,
) {
  const [docs, reviews, requests, offer, closure, appeals, unread] = await Promise.all([
    prisma.document.findMany({
      where: { applicationId: app.id },
      select: { id: true, category: true, uploadedAt: true, verified: true, originalName: true },
    }),
    prisma.admDocumentReview.findMany({ where: { applicationId: app.id } }),
    prisma.admInfoRequest.count({ where: { applicationId: app.id, status: "open" } }),
    prisma.admOffer.findFirst({ where: { applicationId: app.id }, orderBy: { createdAt: "desc" } }),
    prisma.admClosure.findUnique({ where: { applicationId: app.id } }),
    prisma.admAppeal.findMany({ where: { applicationId: app.id }, select: { status: true } }),
    prisma.admMessage.count({
      where: { applicationId: app.id, readAt: null, direction: { not: "inbound" } },
    }),
  ]);
  const rows = documentStatus(
    requiredDocuments({ priorLearningClaim: app.priorLearningClaim }),
    docs,
    reviews,
  );
  const counts = countByStatus(rows);
  const offerStatus = offer
    ? isExpired(offer.status, offer.expiresAt, now)
      ? "expired"
      : offer.status
    : null;
  return {
    counts,
    unread,
    offer,
    input: {
      status: app.status,
      missingRequiredDocs: counts.missing,
      needsReplacementDocs: counts.needsReplacement,
      openInfoRequests: requests,
      offerStatus,
      offerExpiresAt: offer?.expiresAt ?? null,
      closureKind: closure?.kind ?? null,
      openAppeal: appeals.some((a) => isOpenAppeal(a.status)),
      now,
    },
  };
}

export async function dashboard(userId: string) {
  const now = new Date();
  const apps = await myApplications(userId);
  const cards = [];
  for (const a of apps) {
    const p = await progressInputs(a, now);
    cards.push({
      id: a.id,
      refNumber: a.refNumber,
      programme: a.programme.name,
      level: a.programme.qualificationLevel,
      status: a.status,
      submittedAt: a.createdAt,
      steps: buildSteps(p.input),
      next: nextAction(p.input),
      documents: p.counts,
      unreadMessages: p.unread,
      closed: p.input.closureKind,
    });
  }
  return { applications: cards, total: cards.length };
}

export async function timeline(userId: string, applicationId: string) {
  const app = await ownedApplication(userId, applicationId);
  const events = await prisma.admApplicationEvent.findMany({
    where: { applicationId, visibleToApplicant: true },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const synthetic = [
    {
      id: "submitted",
      kind: "submitted",
      title: "Application submitted",
      detail: null as string | null,
      createdAt: app.createdAt,
    },
  ];
  return {
    refNumber: app.refNumber,
    programme: app.programme.name,
    status: app.status,
    events: [
      ...events.map((e) => ({
        id: e.id,
        kind: e.kind,
        title: e.title,
        detail: e.detail,
        createdAt: e.createdAt,
      })),
      ...synthetic,
    ],
  };
}

export async function applicationSummary(userId: string, applicationId: string) {
  const app = await ownedApplication(userId, applicationId);
  const p = await progressInputs(app, new Date());
  return {
    id: app.id,
    refNumber: app.refNumber,
    fullName: app.fullName,
    email: app.email,
    phone: app.phone,
    programme: app.programme.name,
    studyMode: app.studyMode,
    kcseIndex: app.kcseIndex,
    kcseGrade: app.kcseGrade,
    status: app.status,
    decisionNote: ["REJECTED", "WAITLISTED", "ADMITTED"].includes(app.status)
      ? app.decisionNote
      : null,
    decidedAt: ["REJECTED", "WAITLISTED", "ADMITTED"].includes(app.status) ? app.updatedAt : null,
    steps: buildSteps(p.input),
    next: nextAction(p.input),
    closed: await isClosed(app.id),
  };
}
