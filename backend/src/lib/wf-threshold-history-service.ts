// B3 DIR-026 — who changed approval thresholds, what moved, and who was refused by the capability check.
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";
import {
  diffBands,
  riskNote,
  CAPABILITY_DENIAL_LABELS,
  type BandSnapshot,
} from "./wf-threshold-history-rules.js";
import { fail, nameMap, toNum, type Actor } from "./wf-common.js";

const snapshot = (
  stages: { order: number; name: string; minAmount: unknown; maxAmount: unknown }[],
): BandSnapshot[] =>
  stages.map((s) => ({
    order: s.order,
    name: s.name,
    minAmount: toNum(s.minAmount),
    maxAmount: toNum(s.maxAmount),
  }));

export async function bandsOfDefinition(
  definitionId: string,
): Promise<{ name: string; unit: string | null; bands: BandSnapshot[] } | null> {
  const def = await prisma.workflowDefinition.findUnique({
    where: { id: definitionId },
    include: { stages: { orderBy: { order: "asc" } } },
  });
  return def ? { name: def.name, unit: def.valueUnit, bands: snapshot(def.stages) } : null;
}

/** Called by saveBands once the new version is published. */
export async function recordThresholdChange(
  actor: Actor,
  i: {
    oldDefinitionId: string;
    newDefinitionId: string;
    changeNote: string;
    valueUnit?: string | null;
  },
) {
  const [oldDef, newDef] = await Promise.all([
    prisma.workflowDefinition.findUnique({
      where: { id: i.oldDefinitionId },
      include: { stages: { orderBy: { order: "asc" } } },
    }),
    prisma.workflowDefinition.findUnique({
      where: { id: i.newDefinitionId },
      include: { stages: { orderBy: { order: "asc" } } },
    }),
  ]);
  if (!oldDef || !newDef) return null;
  return prisma.wfThresholdChange.create({
    data: {
      definitionId: newDef.versionGroupId ?? newDef.id,
      definitionName: newDef.name,
      fromVersion: oldDef.version,
      toVersion: newDef.version,
      valueUnit: i.valueUnit ?? newDef.valueUnit ?? null,
      changedById: actor.id,
      changeNote: i.changeNote.trim(),
      before: snapshot(oldDef.stages) as unknown as Prisma.InputJsonValue,
      after: snapshot(newDef.stages) as unknown as Prisma.InputJsonValue,
    },
  });
}

const asBands = (v: unknown): BandSnapshot[] => (Array.isArray(v) ? (v as BandSnapshot[]) : []);

export async function thresholdHistory(filter: { definitionId?: string; days?: number }) {
  const since = new Date(Date.now() - (filter.days ?? 365) * 86_400_000);
  const rows = await prisma.wfThresholdChange.findMany({
    where: {
      createdAt: { gte: since },
      ...(filter.definitionId ? { definitionId: filter.definitionId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const names = await nameMap(rows.map((r) => r.changedById));
  return rows.map((r) => {
    const before = asBands(r.before);
    const after = asBands(r.after);
    return {
      id: r.id,
      definitionId: r.definitionId,
      workflow: r.definitionName,
      fromVersion: r.fromVersion,
      toVersion: r.toVersion,
      changedBy: names.get(r.changedById) ?? "Unknown user",
      changeNote: r.changeNote,
      at: r.createdAt.toISOString(),
      changes: diffBands(before, after, r.valueUnit ?? ""),
      warning: riskNote(before, after),
    };
  });
}

export async function capabilityDenials(days = 90) {
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await prisma.auditLog.findMany({
    where: {
      action: "B2_CAPABILITY_DENIED",
      createdAt: { gte: since },
      entityId: { in: Object.keys(CAPABILITY_DENIAL_LABELS) },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const names = await nameMap(rows.map((r) => r.userId));
  return rows.map((r) => ({
    id: r.id,
    capability: r.entityId ?? "",
    label: CAPABILITY_DENIAL_LABELS[r.entityId ?? ""] ?? r.entityId ?? "",
    who: names.get(r.userId ?? "") ?? "Unknown user",
    role: ((r.metadata ?? {}) as { role?: string }).role ?? "",
    at: r.createdAt.toISOString(),
  }));
}

export async function workflowChoices() {
  const rows = await prisma.workflowDefinition.findMany({
    where: { supersededAt: null },
    select: { id: true, name: true, versionGroupId: true, version: true, valueUnit: true },
    orderBy: { name: "asc" },
  });
  return rows.map((d) => ({
    id: d.versionGroupId ?? d.id,
    name: d.name,
    version: d.version,
    unit: d.valueUnit,
  }));
}

export async function currentBands(definitionId: string) {
  const def = await prisma.workflowDefinition.findFirst({
    where: { OR: [{ id: definitionId }, { versionGroupId: definitionId }], supersededAt: null },
    include: { stages: { orderBy: { order: "asc" } } },
  });
  if (!def) fail(404, "Workflow not found.");
  return { name: def.name, version: def.version, unit: def.valueUnit, bands: snapshot(def.stages) };
}
