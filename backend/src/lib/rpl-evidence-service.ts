// A30 CMP032 — RPL evidence service: attach, review, and gate the credit decision on assessed evidence.
import { prisma } from "./prisma.js";
import {
  canAddEvidence,
  checkDecision,
  checkEvidenceInput,
  checkReview,
} from "./rpl-evidence-rules.js";

function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}

type EvidenceInput = {
  title: string;
  description: string;
  evidenceUrl?: string | null;
  fileAssetId?: string | null;
  competencyId?: string | null;
};

export async function addEvidence(
  applicationId: string,
  input: EvidenceInput,
  actorId: string | null,
) {
  const app = await prisma.rplApplication.findUnique({ where: { id: applicationId } });
  if (!app) fail(404, "Application not found.");
  const closed = canAddEvidence(app.status);
  if (closed) fail(409, closed);
  const bad = checkEvidenceInput(input);
  if (bad) fail(400, bad);
  if (input.competencyId) {
    const c = await prisma.competency.findFirst({
      where: { id: input.competencyId, programmeId: app.programmeId },
    });
    if (!c) fail(400, "That competency is not part of the applied programme.");
  }
  const row = await prisma.rplEvidence.create({
    data: {
      applicationId,
      competencyId: input.competencyId ?? null,
      title: input.title.trim(),
      description: input.description.trim(),
      evidenceUrl: input.evidenceUrl ?? null,
      fileAssetId: input.fileAssetId ?? null,
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "RPL_EVIDENCE_ADDED",
      entityType: "RplApplication",
      entityId: applicationId,
    },
  });
  return row;
}

export async function addEvidenceByCode(trackingCode: string, input: EvidenceInput) {
  const app = await prisma.rplApplication.findUnique({ where: { trackingCode } });
  if (!app) fail(404, "That tracking code was not recognised.");
  return addEvidence(app.id, input, null);
}

export async function reviewEvidence(
  evidenceId: string,
  input: { status: string; note?: string | null },
  assessorId: string,
) {
  const bad = checkReview(input);
  if (bad) fail(400, bad);
  const ev = await prisma.rplEvidence.findUnique({ where: { id: evidenceId } });
  if (!ev) fail(404, "Evidence not found.");
  const row = await prisma.rplEvidence.update({
    where: { id: evidenceId },
    data: {
      status: input.status,
      reviewNote: input.note ?? null,
      reviewedById: assessorId,
      reviewedAt: new Date(),
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: assessorId,
      action: `RPL_EVIDENCE_${input.status.toUpperCase()}`,
      entityType: "RplEvidence",
      entityId: evidenceId,
    },
  });
  return row;
}

export async function listEvidence(applicationId: string) {
  return prisma.rplEvidence.findMany({ where: { applicationId }, orderBy: { createdAt: "asc" } });
}

export async function publicStatus(trackingCode: string) {
  const app = await prisma.rplApplication.findUnique({
    where: { trackingCode },
    include: {
      programme: { select: { name: true } },
      evidence: { select: { id: true, title: true, status: true, reviewNote: true } },
    },
  });
  if (!app) fail(404, "That tracking code was not recognised.");
  return {
    status: app.status,
    decision: app.decision,
    programme: app.programme.name,
    evidence: app.evidence,
  };
}

export async function decideWithEvidence(
  applicationId: string,
  decision: string,
  creditedUnits: string[],
  assessorId: string,
) {
  const evidence = await prisma.rplEvidence.findMany({
    where: { applicationId },
    select: { status: true },
  });
  const bad = checkDecision({ decision, creditedUnits, evidence });
  if (bad) fail(409, bad);
  const application = await prisma.rplApplication.update({
    where: { id: applicationId },
    data: { status: "decided", decision, creditedUnits, assessorId, decidedAt: new Date() },
  });
  await prisma.auditLog.create({
    data: {
      userId: assessorId,
      action: `RPL_${decision.toUpperCase()}`,
      entityType: "RplApplication",
      entityId: applicationId,
    },
  });
  return application;
}
