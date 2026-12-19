// B2 APP-004 (applicant view) and the staff side of document review (feeds ADS-006).
import { prisma } from "./prisma.js";
import {
  ownedApplication,
  staffApplication,
  logEvent,
  messageApplicant,
  fail,
  audit,
  type Actor,
} from "./adm-common.js";
import {
  requiredDocuments,
  documentStatus,
  countByStatus,
  reviewProblem,
} from "./applicant-document-rules.js";

async function rowsFor(app: { id: string; priorLearningClaim: boolean }) {
  const [docs, reviews] = await Promise.all([
    prisma.document.findMany({
      where: { applicationId: app.id },
      select: { id: true, category: true, uploadedAt: true, verified: true, originalName: true },
    }),
    prisma.admDocumentReview.findMany({ where: { applicationId: app.id } }),
  ]);
  return documentStatus(
    requiredDocuments({ priorLearningClaim: app.priorLearningClaim }),
    docs,
    reviews,
  );
}

export async function myDocumentStatus(userId: string, applicationId: string) {
  const app = await ownedApplication(userId, applicationId);
  const rows = await rowsFor(app);
  const files = await prisma.document.findMany({
    where: { applicationId },
    orderBy: { uploadedAt: "desc" },
    select: { id: true, category: true, originalName: true },
  });
  return {
    refNumber: app.refNumber,
    rows,
    files,
    counts: countByStatus(rows),
    complete: rows.every((r) => r.status === "accepted" || r.status === "received"),
  };
}

export async function staffDocumentStatus(applicationId: string) {
  const app = await staffApplication(applicationId);
  const rows = await rowsFor(app);
  const all = await prisma.document.findMany({
    where: { applicationId },
    orderBy: { uploadedAt: "desc" },
    select: {
      id: true,
      category: true,
      originalName: true,
      uploadedAt: true,
      verified: true,
      fileUrl: true,
    },
  });
  return {
    refNumber: app.refNumber,
    applicant: app.fullName,
    rows,
    counts: countByStatus(rows),
    files: all,
  };
}

export async function reviewDocument(
  actor: Actor,
  documentId: string,
  input: { status: string; reason?: string },
) {
  const doc = await prisma.document.findUnique({ where: { id: documentId } });
  if (!doc?.applicationId) fail(404, "Document not found.");
  const bad = reviewProblem(input.status, input.reason);
  if (bad) fail(400, bad);
  const app = await staffApplication(doc.applicationId);
  const rev = await prisma.admDocumentReview.create({
    data: {
      documentId,
      applicationId: app.id,
      status: input.status,
      reason: input.reason?.trim() ?? null,
      reviewedById: actor.id,
    },
  });
  if (input.status === "accepted") {
    await prisma.document.update({
      where: { id: documentId },
      data: { verified: true, verifiedById: actor.id, verifiedAt: new Date() },
    });
  }
  const label = doc.originalName ?? doc.category;
  if (input.status === "needs_replacement") {
    await logEvent(app.id, "document_rejected", "A document needs replacing", {
      detail: `${label}: ${input.reason}`,
      actor,
    });
    await messageApplicant(
      app,
      "status_updates",
      "Please replace a document",
      `We could not accept "${label}". ${input.reason}`,
      { templateKey: "doc_replace", sentById: actor.id },
    );
  } else {
    await logEvent(app.id, "document_accepted", "A document was accepted", {
      detail: label,
      actor,
    });
  }
  await audit(actor, "DOC_REVIEW", app.id, { documentId, status: input.status });
  return rev;
}
