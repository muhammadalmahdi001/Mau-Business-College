// B2 ADS-009 / ADS-010 / APP-006 / APP-007 — offer letters, capacity-checked issue, applicant response.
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
  ADM_OVERRIDE_ROLES,
  COLLEGE_NAME,
  type Actor,
} from "./adm-common.js";
import {
  offerProblem,
  respondProblem,
  renderLetter,
  defaultExpiry,
  isExpired,
} from "./admission-offer-rules.js";
import { overrideProblem } from "./intake-capacity-rules.js";
import { assertCapability } from "./capability-matrix-service.js"; // B3 DIR-027
import { assertNoticeAcknowledged } from "./adm-dp-notice-service.js"; // B3 APP-010
import { verdictFor } from "./programme-intake-capacity-service.js";
import { closeApplication } from "./application-closure-service.js";

type IssueInput = {
  intakeKey: string;
  conditions?: string[];
  expiresAt?: string;
  overrideReason?: string;
};

export async function previewOffer(actor: Actor, applicationId: string, input: IssueInput) {
  const app = await staffApplication(applicationId);
  const now = new Date();
  const expiresAt = input.expiresAt ? new Date(input.expiresAt) : defaultExpiry(now);
  const verdict = await verdictFor(app.programmeId, input.intakeKey, 1);
  const prior = await prisma.admOffer.count({ where: { applicationId } });
  const letter = renderLetter({
    applicantName: app.fullName,
    refNumber: app.refNumber,
    programmeName: app.programme.name,
    qualificationLevel: app.programme.qualificationLevel,
    studyMode: app.studyMode,
    intakeKey: input.intakeKey,
    conditions: input.conditions ?? [],
    expiresAt,
    issuedAt: now,
    version: prior + 1,
    collegeName: COLLEGE_NAME,
  });
  return {
    letter,
    capacity: verdict,
    expiresAt,
    canOverride: (ADM_OVERRIDE_ROLES as readonly string[]).includes(actor.role),
  };
}

export async function issueOffer(actor: Actor, applicationId: string, input: IssueInput) {
  const app = await staffApplication(applicationId);
  const now = new Date();
  const expiresAt = input.expiresAt ? new Date(input.expiresAt) : defaultExpiry(now);
  const active = await prisma.admOffer.count({
    where: { applicationId, status: { in: ["issued", "accepted"] } },
  });
  const bad = offerProblem({
    applicationStatus: app.status,
    closed: !!(await isClosed(applicationId)),
    activeOffer: active > 0,
    intakeKey: input.intakeKey,
    expiresAt,
    now,
  });
  if (bad) fail(409, bad);
  const verdict = await verdictFor(app.programmeId, input.intakeKey, 1);
  const over = overrideProblem(verdict, input.overrideReason, actor.role, ADM_OVERRIDE_ROLES);
  if (over) fail(409, over);
  if (verdict.level === "full") await assertCapability(actor, "admissions.over_capacity"); // B3 DIR-027 / ADS-015
  const prior = await prisma.admOffer.count({ where: { applicationId } });
  const letterText = renderLetter({
    applicantName: app.fullName,
    refNumber: app.refNumber,
    programmeName: app.programme.name,
    qualificationLevel: app.programme.qualificationLevel,
    studyMode: app.studyMode,
    intakeKey: input.intakeKey,
    conditions: input.conditions ?? [],
    expiresAt,
    issuedAt: now,
    version: prior + 1,
    collegeName: COLLEGE_NAME,
  });
  const offer = await prisma.admOffer.create({
    data: {
      applicationId,
      version: prior + 1,
      programmeId: app.programmeId,
      intakeKey: input.intakeKey,
      studyMode: app.studyMode,
      conditions: input.conditions ?? [],
      letterText,
      issuedById: actor.id,
      expiresAt,
      overrideReason: verdict.level === "full" ? input.overrideReason!.trim() : null,
    },
  });
  await logEvent(applicationId, "offer_issued", "You have an offer of admission", {
    detail: `Reply by ${expiresAt.toDateString()}`,
    actor,
  });
  await messageApplicant(
    app,
    "offers",
    "Your offer of admission",
    `Congratulations. Your offer is ready in your applicant portal. Please reply by ${expiresAt.toDateString()}.`,
    { templateKey: "offer_issued", sentById: actor.id },
  );
  await audit(actor, "OFFER_ISSUE", applicationId, {
    offerId: offer.id,
    intakeKey: input.intakeKey,
    overCapacity: verdict.level === "full",
  });
  return offer;
}

export async function withdrawOffer(actor: Actor, offerId: string, reason: string) {
  if (reason.trim().length < 5) fail(400, "Give a reason for withdrawing the offer.");
  const offer = await prisma.admOffer.findUnique({ where: { id: offerId } });
  if (!offer) fail(404, "Offer not found.");
  if (offer.status !== "issued" && offer.status !== "accepted")
    fail(409, `A ${offer.status} offer cannot be withdrawn.`);
  await prisma.admOffer.update({
    where: { id: offerId },
    data: { status: "withdrawn", withdrawnReason: reason.trim() },
  });
  const app = await staffApplication(offer.applicationId);
  await logEvent(app.id, "offer_withdrawn", "Your offer was withdrawn", { detail: reason, actor });
  await messageApplicant(app, "offers", "Your offer was withdrawn", reason, {
    templateKey: "offer_withdrawn",
    sentById: actor.id,
  });
  await audit(actor, "OFFER_WITHDRAW", app.id, { offerId, reason });
  return { ok: true };
}

export async function offersForApplication(applicationId: string) {
  await staffApplication(applicationId);
  const rows = await prisma.admOffer.findMany({
    where: { applicationId },
    orderBy: { createdAt: "desc" },
  });
  const names = await staffNames(rows.map((r) => r.issuedById));
  const now = new Date();
  return rows.map((o) => ({
    ...o,
    status: isExpired(o.status, o.expiresAt, now) ? "expired" : o.status,
    issuedBy: names.get(o.issuedById) ?? "",
  }));
}

/** Staff desk: admitted applications that still need an offer, and offers waiting for a reply. */
export async function offerDesk() {
  const now = new Date();
  const admitted = await prisma.application.findMany({
    where: { status: "ADMITTED" },
    include: { programme: { select: { name: true } } },
    orderBy: { updatedAt: "asc" },
    take: 300,
  });
  const offers = await prisma.admOffer.findMany({
    where: { applicationId: { in: admitted.map((a) => a.id) } },
    orderBy: { createdAt: "desc" },
  });
  const closures = await prisma.admClosure.findMany({
    where: { applicationId: { in: admitted.map((a) => a.id) } },
    select: { applicationId: true },
  });
  const closed = new Set(closures.map((c) => c.applicationId));
  return admitted
    .filter((a) => !closed.has(a.id))
    .map((a) => {
      const latest = offers.find((o) => o.applicationId === a.id);
      const status = latest
        ? isExpired(latest.status, latest.expiresAt, now)
          ? "expired"
          : latest.status
        : "none";
      return {
        applicationId: a.id,
        refNumber: a.refNumber,
        applicant: a.fullName,
        programme: a.programme.name,
        offerStatus: status,
        intakeKey: latest?.intakeKey ?? null,
        expiresAt: latest?.expiresAt ?? null,
        offerId: latest?.id ?? null,
      };
    });
}

export async function myOffer(userId: string, applicationId: string) {
  const app = await ownedApplication(userId, applicationId);
  const offer = await prisma.admOffer.findFirst({
    where: { applicationId },
    orderBy: { createdAt: "desc" },
  });
  if (!offer) return { offer: null, refNumber: app.refNumber };
  const now = new Date();
  const status = isExpired(offer.status, offer.expiresAt, now) ? "expired" : offer.status;
  return {
    refNumber: app.refNumber,
    offer: {
      id: offer.id,
      status,
      letterText: offer.letterText,
      expiresAt: offer.expiresAt,
      issuedAt: offer.issuedAt,
      intakeKey: offer.intakeKey,
      respondedAt: offer.respondedAt,
      canRespond: status === "issued",
    },
  };
}

export async function respond(userId: string, offerId: string, decision: string, note?: string) {
  await assertNoticeAcknowledged(userId); // B3 APP-010
  const offer = await prisma.admOffer.findUnique({ where: { id: offerId } });
  if (!offer) fail(404, "Offer not found.");
  const app = await ownedApplication(userId, offer.applicationId);
  const now = new Date();
  const bad = respondProblem({
    offerStatus: offer.status,
    expiresAt: offer.expiresAt,
    now,
    decision,
  });
  if (bad) fail(409, bad);
  const accepted = decision === "accept";
  await prisma.admOffer.update({
    where: { id: offerId },
    data: {
      status: accepted ? "accepted" : "declined",
      respondedAt: now,
      responseNote: note?.trim() || null,
    },
  });
  await logEvent(
    app.id,
    accepted ? "offer_accepted" : "offer_declined",
    accepted ? "You accepted your offer" : "You declined your offer",
  );
  const officers = await prisma.user.findMany({
    where: { role: { in: ["ADMISSIONS_OFFICER", "REGISTRAR"] }, isActive: true },
    select: { id: true },
    take: 50,
  });
  for (const o of officers) {
    await prisma.notification
      .create({
        data: {
          userId: o.id,
          channel: "in_app",
          title: `Offer ${accepted ? "accepted" : "declined"}: ${app.refNumber}`,
          body: `${app.fullName} ${accepted ? "accepted" : "declined"} the offer.`,
          sentAt: now,
        },
      })
      .catch(() => null);
  }
  if (!accepted)
    await closeApplication(
      { id: userId, role: "APPLICANT" },
      app.id,
      { kind: "offer_declined", reason: note?.trim() || "Applicant declined the offer." },
      { skipAuth: true },
    );
  return { status: accepted ? "accepted" : "declined" };
}

/** Job: mark lapsed offers expired and close their applications. */
export async function expireLapsedOffers(now = new Date()): Promise<number> {
  const lapsed = await prisma.admOffer.findMany({
    where: { status: "issued", expiresAt: { lte: now } },
  });
  for (const o of lapsed) {
    await prisma.admOffer.update({ where: { id: o.id }, data: { status: "expired" } });
    await logEvent(o.applicationId, "offer_expired", "Your offer expired");
    await closeApplication(
      { id: "system", role: "SYSTEM" },
      o.applicationId,
      { kind: "offer_expired", reason: "No reply before the offer expired." },
      { skipAuth: true },
    ).catch(() => null);
  }
  return lapsed.length;
}
