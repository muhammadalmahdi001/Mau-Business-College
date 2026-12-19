// A18 (CMP035, REG008, REG009) — database side of requirement mapping, source/version and the gap report.
import { prisma } from "./prisma.js";
import {
  effectiveEvidenceCount,
  gapReport,
  isTargetType,
  mayMap,
  sourceProblem,
} from "./compliance-mapping-rules.js";

export class MappingError extends Error {
  constructor(
    message: string,
    public status = 400,
    public code?: string,
  ) {
    super(message);
  }
}
type Actor = { id: string; role: string };
const READERS = [
  "QA_OFFICER",
  "REGISTRAR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "AUDITOR",
  "REGULATORY_INSPECTOR",
  "SUPER_ADMIN",
];
const audit = (
  userId: string,
  action: string,
  entityId: string,
  metadata: Record<string, unknown>,
) =>
  prisma.auditLog
    .create({
      data: {
        userId,
        action,
        entityType: "ComplianceRequirement",
        entityId,
        metadata: metadata as object,
      },
    })
    .catch(() => undefined);

async function targetLabel(type: string, id: string): Promise<string | null> {
  if (type === "programme")
    return (
      (await prisma.programme.findUnique({ where: { id }, select: { name: true } }))?.name ?? null
    );
  if (type === "unit") {
    const u = await prisma.unit.findUnique({ where: { id }, select: { code: true, title: true } });
    return u ? `${u.code} ${u.title}` : null;
  }
  if (type === "course")
    return (
      (await prisma.course.findUnique({ where: { id }, select: { title: true } }))?.title ?? null
    );
  if (type === "assessment")
    return (
      (await prisma.assessment.findUnique({ where: { id }, select: { title: true } }))?.title ??
      null
    ); // A37 REG007
  const c = await prisma.competency.findUnique({ where: { id }, select: { name: true } });
  return c?.name ?? null;
}

export async function addMapping(
  actor: Actor,
  requirementId: string,
  input: { targetType: string; targetId: string; note?: string },
) {
  if (!mayMap(actor.role))
    throw new MappingError(
      "Only the quality office, registrar or principal can map requirements.",
      403,
      "FORBIDDEN",
    );
  if (!isTargetType(input.targetType))
    throw new MappingError(
      "Map to a programme, course, unit, competency or assessment.",
      400,
      "BAD_TARGET",
    );
  if (
    !(await prisma.complianceRequirement.findUnique({
      where: { id: requirementId },
      select: { id: true },
    }))
  )
    throw new MappingError("Requirement not found.", 404, "NOT_FOUND");
  const label = await targetLabel(input.targetType, input.targetId);
  if (!label) throw new MappingError("That item was not found.", 404, "TARGET_NOT_FOUND");
  const dup = await prisma.complianceMapping.findUnique({
    where: {
      requirementId_targetType_targetId: {
        requirementId,
        targetType: input.targetType,
        targetId: input.targetId,
      },
    },
  });
  if (dup)
    throw new MappingError("This requirement is already mapped to that item.", 409, "DUPLICATE");
  const row = await prisma.complianceMapping.create({
    data: {
      requirementId,
      targetType: input.targetType,
      targetId: input.targetId,
      targetLabel: label,
      note: input.note?.trim() || null,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "compliance.mapping.add", requirementId, {
    targetType: input.targetType,
    targetId: input.targetId,
  });
  return row;
}

export async function removeMapping(actor: Actor, mappingId: string) {
  if (!mayMap(actor.role))
    throw new MappingError(
      "Only the quality office, registrar or principal can map requirements.",
      403,
      "FORBIDDEN",
    );
  const m = await prisma.complianceMapping.findUnique({ where: { id: mappingId } });
  if (!m) throw new MappingError("Mapping not found.", 404, "NOT_FOUND");
  await prisma.complianceMapping.delete({ where: { id: mappingId } });
  await audit(actor.id, "compliance.mapping.remove", m.requirementId, {
    targetType: m.targetType,
    targetId: m.targetId,
  });
  return { ok: true };
}

export async function listMappings(
  actor: Actor,
  q: { requirementId?: string; targetType?: string; targetId?: string },
) {
  if (!READERS.includes(actor.role))
    throw new MappingError("Your role cannot see compliance mappings.", 403, "FORBIDDEN");
  return prisma.complianceMapping.findMany({
    where: {
      ...(q.requirementId ? { requirementId: q.requirementId } : {}),
      ...(q.targetType ? { targetType: q.targetType } : {}),
      ...(q.targetId ? { targetId: q.targetId } : {}),
    },
    include: {
      requirement: {
        select: { regulator: true, requirement: true, status: true, sourceVersion: true },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
}

/** CMP035 — record the document and edition a requirement comes from. The previous source is kept in the audit log. */
export async function setSource(
  actor: Actor,
  requirementId: string,
  input: {
    sourceDocument?: string | null;
    sourceVersion?: string | null;
    effectiveFrom?: string | null;
  },
) {
  if (!mayMap(actor.role))
    throw new MappingError(
      "Only the quality office, registrar or principal can change a requirement's source.",
      403,
      "FORBIDDEN",
    );
  const bad = sourceProblem(input);
  if (bad) throw new MappingError(bad, 400, "BAD_SOURCE");
  const before = await prisma.complianceRequirement.findUnique({
    where: { id: requirementId },
    select: { sourceDocument: true, sourceVersion: true, effectiveFrom: true },
  });
  if (!before) throw new MappingError("Requirement not found.", 404, "NOT_FOUND");
  const updated = await prisma.complianceRequirement.update({
    where: { id: requirementId },
    data: {
      sourceDocument: input.sourceDocument?.trim() || null,
      sourceVersion: input.sourceVersion?.trim() || null,
      effectiveFrom: input.effectiveFrom ? new Date(input.effectiveFrom) : null,
    },
  });
  await audit(actor.id, "compliance.source.set", requirementId, {
    before,
    after: {
      sourceDocument: updated.sourceDocument,
      sourceVersion: updated.sourceVersion,
      effectiveFrom: updated.effectiveFrom,
    },
  });
  return updated;
}

/** REG009 — every requirement with something outstanding, worst first. */
export async function complianceGaps(actor: Actor) {
  if (!READERS.includes(actor.role))
    throw new MappingError("Your role cannot see compliance gaps.", 403, "FORBIDDEN");
  const reqs = await prisma.complianceRequirement.findMany({
    select: {
      id: true,
      regulator: true,
      requirement: true,
      mandatory: true,
      status: true,
      nextReviewDue: true,
      sourceDocument: true,
      evidenceDocUrl: true,
      _count: { select: { evidenceVersions: true, mappings: true } },
      correctiveActions: {
        where: { status: { in: ["open", "in_progress"] } },
        select: { id: true },
      },
    },
    take: 2000,
  });
  return gapReport(
    reqs.map((r) => ({
      id: r.id,
      regulator: r.regulator,
      requirement: r.requirement,
      mandatory: r.mandatory,
      status: r.status,
      nextReviewDue: r.nextReviewDue,
      sourceDocument: r.sourceDocument,
      evidenceCount: effectiveEvidenceCount(r._count.evidenceVersions, r.evidenceDocUrl),
      mappingCount: r._count.mappings,
      openActions: r.correctiveActions.length,
    })),
    new Date(),
  );
}
