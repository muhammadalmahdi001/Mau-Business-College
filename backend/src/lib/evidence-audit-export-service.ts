// A33 CBA034 — evidence export for an authorised audit: request with a stated purpose, a second person approves, the export is generated once, within 72 hours, with a checksum. Candidate names are replaced by anonymous codes unless the approver allows identity.
import { prisma } from "./prisma.js";
import {
  auditExportDecisionProblem,
  auditExportRequestProblem,
  exportUsable,
  manifestChecksum,
} from "./a33-cba-rules.js";
import { audit, fail } from "./a33-kit.js";

export async function requestAuditExport(
  input: {
    purpose: string;
    programmeId?: string | null;
    evidenceIds?: string[] | null;
    includeIdentity?: boolean;
  },
  actorId: string,
) {
  const bad = auditExportRequestProblem({
    purpose: input.purpose,
    programmeId: input.programmeId ?? null,
    evidenceIds: input.evidenceIds ?? null,
  });
  if (bad) fail(400, bad);
  const row = await prisma.evidenceAuditExport.create({
    data: {
      requestedById: actorId,
      purpose: input.purpose.trim(),
      scope: {
        programmeId: input.programmeId ?? null,
        evidenceIds: input.evidenceIds ?? null,
        includeIdentity: input.includeIdentity === true,
      } as unknown as object,
    },
  });
  await audit(actorId, "EVIDENCE_EXPORT_REQUESTED", "EvidenceAuditExport", row.id);
  return row;
}
export async function decideAuditExport(id: string, approve: boolean, actorId: string) {
  const r = await prisma.evidenceAuditExport.findUnique({ where: { id } });
  if (!r) return fail(404, "Request not found.");
  const bad = auditExportDecisionProblem(r, actorId, approve);
  if (bad) fail(409, bad);
  await audit(
    actorId,
    approve ? "EVIDENCE_EXPORT_APPROVED" : "EVIDENCE_EXPORT_DENIED",
    "EvidenceAuditExport",
    id,
  );
  return prisma.evidenceAuditExport.update({
    where: { id },
    data: {
      status: approve ? "approved" : "denied",
      approvedById: actorId,
      expiresAt: approve ? new Date(Date.now() + 72 * 3_600_000) : null,
    },
  });
}
export async function generateAuditExport(id: string, actorId: string) {
  const r = await prisma.evidenceAuditExport.findUnique({ where: { id } });
  if (!r) return fail(404, "Request not found.");
  if (r.requestedById !== actorId) fail(403, "Only the requester can download the export.");
  const bad = exportUsable(r, new Date());
  if (bad) fail(409, bad);
  const scope = r.scope as {
    programmeId: string | null;
    evidenceIds: string[] | null;
    includeIdentity: boolean;
  };
  const items = await prisma.competencyEvidence.findMany({
    where: scope.evidenceIds?.length
      ? { id: { in: scope.evidenceIds } }
      : { competency: { programmeId: scope.programmeId! } },
    include: {
      competency: { select: { name: true } },
      student: { select: { studentNumber: true, fullName: true } },
    },
    orderBy: { submittedAt: "asc" },
    take: 500,
  });
  const decisions = await prisma.evidenceValidityDecision.findMany({
    where: { evidenceId: { in: items.map((i) => i.id) } },
    orderBy: { createdAt: "asc" },
  });
  const rows = items.map((i, n) => ({
    ref: `E${String(n + 1).padStart(4, "0")}`,
    evidenceId: i.id,
    competency: i.competency.name,
    candidate: scope.includeIdentity
      ? `${i.student.fullName} (${i.student.studentNumber})`
      : `C-${i.studentId.slice(-6)}`,
    status: i.status,
    submittedAt: i.submittedAt,
    reviewedAt: i.reviewedAt,
    fileCount: i.fileAssetIds.length,
    decisions: decisions
      .filter((d) => d.evidenceId === i.id)
      .map((d) => ({
        decision: d.decision,
        valid: d.valid,
        authentic: d.authentic,
        sufficient: d.sufficient,
        current: d.current,
        at: d.createdAt,
      })),
  }));
  const checksum = manifestChecksum(rows);
  await prisma.evidenceAuditExport.update({
    where: { id },
    data: { deliveredAt: new Date(), checksum },
  });
  await audit(actorId, "EVIDENCE_EXPORT_DELIVERED", "EvidenceAuditExport", id, {
    rows: rows.length,
    checksum,
  });
  return { checksum, count: rows.length, rows };
}
export const listAuditExports = (status?: string) =>
  prisma.evidenceAuditExport.findMany({
    where: status ? { status } : {},
    orderBy: { createdAt: "desc" },
    take: 100,
  });
