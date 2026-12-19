// A38 PRV021 — privacy review of new features. Before a feature that handles personal data ships, its feature code (validated against the register's catalogue, REG005) gets a privacy review. Features
// touching special categories (health, children, biometrics, location, disability) must link an approved privacy impact assessment (PRV: PIA). The reviewer cannot be the requester.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { FEATURE_CATALOGUE } from "./feature-catalogue.js";
import { REVIEW_FLOW, reviewNeedsAssessment } from "./a38-prv-rules.js";
const REVIEWERS = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER", "REGISTRAR"];
export async function request(
  actor: { id: string; role: string },
  r: { featureCode: string; collectsPersonalData: boolean; summary: string; assessmentId?: string },
) {
  if (!FEATURE_CATALOGUE[r.featureCode])
    return fail(400, "That feature code is not in the register.");
  if (r.summary.trim().length < 20)
    return fail(400, "Describe what personal data the feature collects and why.");
  if (await prisma.featurePrivacyReview.findUnique({ where: { featureCode: r.featureCode } }))
    return fail(409, "This feature already has a review; reopen it instead.");
  if (
    r.assessmentId &&
    !(await prisma.privacyAssessment.findUnique({
      where: { id: r.assessmentId },
      select: { id: true },
    }))
  )
    return fail(404, "That assessment does not exist.");
  const row = await prisma.featurePrivacyReview.create({
    data: {
      featureCode: r.featureCode,
      collectsPersonalData: r.collectsPersonalData,
      summary: r.summary.trim(),
      assessmentId: r.assessmentId ?? null,
      requestedById: actor.id,
    },
  });
  await audit(actor.id, "PRIVACY_FEATURE_REVIEW_REQUESTED", "FeaturePrivacyReview", row.id, {
    featureCode: r.featureCode,
  });
  return {
    ...row,
    featureName: FEATURE_CATALOGUE[r.featureCode],
    needsAssessment: reviewNeedsAssessment(row.collectsPersonalData, row.summary),
  };
}
export async function decide(
  actor: { id: string; role: string },
  featureCode: string,
  to: string,
  note: string,
  now = new Date(),
) {
  if (!REVIEWERS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.featurePrivacyReview.findUnique({ where: { featureCode } });
  if (!r) return fail(404, "No review for that feature.");
  if (r.requestedById === actor.id) return fail(403, "Someone else must review it.");
  if (!(REVIEW_FLOW[r.status] ?? []).includes(to))
    return fail(409, `A ${r.status} review cannot become ${to}.`);
  if (to !== "approved" && note.trim().length < 10) return fail(400, "Say what must change.");
  if (to === "approved" && reviewNeedsAssessment(r.collectsPersonalData, r.summary)) {
    const a = r.assessmentId
      ? await prisma.privacyAssessment.findUnique({ where: { id: r.assessmentId } })
      : null;
    if (!a || a.status !== "approved")
      return fail(409, "This feature needs an approved privacy impact assessment first.");
  }
  await prisma.featurePrivacyReview.update({
    where: { featureCode },
    data: { status: to, reviewerId: actor.id, decisionNote: note.trim() || null, decidedAt: now },
  });
  await notify(
    r.requestedById,
    `Privacy review: ${to}`,
    `${featureCode} — ${note.trim() || "approved"}`.slice(0, 300),
  );
  await audit(actor.id, "PRIVACY_FEATURE_REVIEW_" + to.toUpperCase(), "FeaturePrivacyReview", r.id);
  return { featureCode, status: to };
}
export async function reopen(actor: { id: string; role: string }, featureCode: string) {
  const r = await prisma.featurePrivacyReview.findUnique({ where: { featureCode } });
  if (!r) return fail(404, "No review.");
  if (r.requestedById !== actor.id && !REVIEWERS.includes(actor.role))
    return fail(403, "Not allowed.");
  if (r.status !== "changes_required")
    return fail(409, "Only a review that needs changes can be resubmitted.");
  await prisma.featurePrivacyReview.update({
    where: { featureCode },
    data: { status: "requested", decidedAt: null },
  });
  return { featureCode, status: "requested" };
}
export async function pending(actor: { role: string }) {
  if (!REVIEWERS.includes(actor.role)) return fail(403, "Not allowed.");
  return prisma.featurePrivacyReview.findMany({
    where: { status: { in: ["requested", "changes_required"] } },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
}
export async function coverage(actor: { role: string }) {
  if (!REVIEWERS.includes(actor.role) && actor.role !== "AUDITOR") return fail(403, "Not allowed.");
  const rows = await prisma.featurePrivacyReview.findMany({ take: 3000 });
  const c = (s: string) => rows.filter((r) => r.status === s).length;
  return {
    reviewed: rows.length,
    approved: c("approved"),
    pending: c("requested"),
    changesRequired: c("changes_required"),
    rejected: c("rejected"),
    personalDataWithoutApproval: rows
      .filter((r) => r.collectsPersonalData && r.status !== "approved")
      .map((r) => r.featureCode),
  };
}
