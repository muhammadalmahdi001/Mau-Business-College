// A31 FDB020 — evidence storage for quality reviews.
import { prisma } from "./prisma.js";
import { canRemove, checkEvidence, type EvidenceInput } from "./quality-evidence-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

async function targetStatus(type: string, id: string): Promise<string | null> {
  if (type === "corrective_action") {
    const r = await prisma.correctiveAction.findUnique({ where: { id }, select: { status: true } });
    if (!r) fail(404, "Corrective action not found.");
    return r!.status;
  }
  if (type === "improvement_action") {
    const r = await prisma.courseImprovementAction.findUnique({
      where: { id },
      select: { status: true },
    });
    if (!r) fail(404, "Improvement action not found.");
    return r!.status;
  }
  const r = await prisma.course.findUnique({ where: { id }, select: { id: true } });
  if (!r) fail(404, "Course not found.");
  return null;
}

export async function addEvidence(input: EvidenceInput, actorId: string) {
  const bad = checkEvidence(input);
  if (bad) fail(400, bad);
  await targetStatus(input.targetType, input.targetId);
  if (input.fileAssetId) {
    const f = await prisma.mediaAsset.findUnique({
      where: { id: input.fileAssetId },
      select: { id: true },
    });
    if (!f) fail(400, "That file was not found.");
  }
  const row = await prisma.qualityEvidence.create({
    data: {
      targetType: input.targetType,
      targetId: input.targetId,
      title: input.title.trim(),
      url: input.url?.trim() || null,
      fileAssetId: input.fileAssetId ?? null,
      note: input.note?.trim() || null,
      addedById: actorId,
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "QUALITY_EVIDENCE_ADDED",
      entityType: input.targetType,
      entityId: input.targetId,
    },
  });
  return row;
}

export async function listEvidence(targetType: string, targetId: string) {
  const rows = await prisma.qualityEvidence.findMany({
    where: { targetType, targetId },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.addedById))] } },
    select: { id: true, email: true },
  });
  const names = new Map(users.map((u) => [u.id, u.email]));
  return rows.map((r) => ({ ...r, addedByName: names.get(r.addedById) ?? "Unknown" }));
}

export async function removeEvidence(id: string, actorId: string, isManager: boolean) {
  const row = await prisma.qualityEvidence.findUnique({ where: { id } });
  if (!row) fail(404, "Evidence not found.");
  const status = await targetStatus(row!.targetType, row!.targetId).catch(() => null);
  const no = canRemove(isManager, row!.addedById, actorId, status);
  if (no) fail(403, no);
  await prisma.qualityEvidence.delete({ where: { id } });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "QUALITY_EVIDENCE_REMOVED",
      entityType: row!.targetType,
      entityId: row!.targetId,
    },
  });
  return { ok: true };
}
