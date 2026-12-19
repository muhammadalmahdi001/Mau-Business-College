// B2 WFL-011 — workflow definitions are versioned. Editing publishes a new version; running requests stay on theirs.
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";
import { parseRequiredEvidence } from "./wf-engine-guard-rules.js";
import { diffStages, type VersionStage } from "./wf-versioning-rules.js";
import {
  approversByStage,
  audit,
  fail,
  isWfAdmin,
  ruleStages,
  type Actor,
  type StageRow,
} from "./wf-common.js";
import { validateBands } from "./wf-threshold-rules.js";

export type StageInput = {
  name: string;
  approverRole: string;
  approverUserIds?: string[];
  minAmount?: number | null;
  maxAmount?: number | null;
  requiredEvidence?: { label: string; required?: boolean }[];
  dueInHours?: number | null;
  escalateAfterHours?: number | null;
  escalateToRole?: string | null;
  allowResubmit?: boolean;
  requireDistinctActor?: boolean;
};

export type PublishInput = {
  stages: StageInput[];
  changeNote: string;
  name?: string;
  description?: string;
  valueUnit?: string | null;
};

function stageData(s: StageInput, order: number) {
  return {
    order,
    name: s.name.trim(),
    approverRole: s.approverRole as never,
    minAmount: s.minAmount ?? null,
    maxAmount: s.maxAmount ?? null,
    requiredEvidence: (s.requiredEvidence?.length
      ? parseRequiredEvidence(s.requiredEvidence)
      : undefined) as Prisma.InputJsonValue | undefined,
    dueInHours: s.dueInHours ?? null,
    escalateAfterHours: s.escalateAfterHours ?? null,
    escalateToRole: (s.escalateToRole ?? null) as never,
    allowResubmit: s.allowResubmit ?? true,
    requireDistinctActor: s.requireDistinctActor ?? true,
  };
}

export function checkStageInputs(stages: StageInput[]): void {
  if (!stages.length) fail(400, "A workflow needs at least one stage.");
  for (const [i, s] of stages.entries()) {
    if (s.name.trim().length < 2) fail(400, `Stage ${i + 1} needs a name.`);
    if (s.escalateAfterHours && !s.escalateToRole)
      fail(400, `Stage ${i + 1}: choose who it escalates to.`);
    if (s.dueInHours !== null && s.dueInHours !== undefined && s.dueInHours < 1)
      fail(400, `Stage ${i + 1}: the deadline must be at least 1 hour.`);
  }
  const errors = validateBands(
    stages.map((s, i) => ({
      order: i + 1,
      name: s.name,
      approverRole: s.approverRole,
      minAmount: s.minAmount,
      maxAmount: s.maxAmount,
    })),
  ).filter((b) => b.severity === "error");
  if (errors.length) fail(400, errors[0].message);
}

/** Publishes `changeNote`d edits of a definition as a new version and retires the old one. */
export async function publishVersion(actor: Actor, definitionId: string, input: PublishInput) {
  if (!isWfAdmin(actor.role))
    fail(
      403,
      "Only the Principal, Deputy Principal or Super Admin can publish a workflow version.",
    );
  if (input.changeNote.trim().length < 5) fail(400, "Describe what changed in this version.");
  checkStageInputs(input.stages);
  const current = await prisma.workflowDefinition.findUnique({
    where: { id: definitionId },
    include: { stages: true },
  });
  if (!current) fail(404, "Workflow not found.");
  if (current.supersededAt)
    fail(409, "A newer version of this workflow exists. Open the latest version to edit it.");
  const groupId = current.versionGroupId ?? current.id;

  const created = await prisma.$transaction(async (tx) => {
    if (!current.versionGroupId)
      await tx.workflowDefinition.update({
        where: { id: current.id },
        data: { versionGroupId: groupId },
      });
    const next = await tx.workflowDefinition.create({
      data: {
        name: input.name?.trim() || current.name,
        description: input.description ?? current.description,
        category: current.category,
        isActive: current.isActive,
        createdById: actor.id,
        settings: (current.settings ?? undefined) as Prisma.InputJsonValue | undefined,
        version: current.version + 1,
        versionGroupId: groupId,
        changeNote: input.changeNote.trim(),
        valueUnit: input.valueUnit === undefined ? current.valueUnit : input.valueUnit,
        stages: { create: input.stages.map((s, i) => stageData(s, i + 1)) },
      },
      include: { stages: { orderBy: { order: "asc" } } },
    });
    for (const [i, s] of input.stages.entries()) {
      const ids = [...new Set(s.approverUserIds ?? [])];
      if (ids.length)
        await tx.wfStageApprover.createMany({
          data: ids.map((userId) => ({ stageId: next.stages[i].id, userId, addedById: actor.id })),
        });
    }
    await tx.workflowDefinition.update({
      where: { id: current.id },
      data: { supersededAt: new Date(), isActive: false },
    });
    return next;
  });
  await prisma.auditLog
    .create({
      data: {
        userId: actor.id,
        action: "B2_WF_VERSION_PUBLISHED",
        entityType: "WorkflowDefinition",
        entityId: created.id,
        metadata: { from: current.id, version: created.version },
      },
    })
    .catch(() => null);
  return created;
}

async function withApprovers(def: { stages: StageRow[] }) {
  const map = await approversByStage(def.stages.map((s) => s.id));
  return ruleStages(def.stages, map);
}

export async function listVersions(definitionId: string) {
  const def = await prisma.workflowDefinition.findUnique({
    where: { id: definitionId },
    select: { id: true, versionGroupId: true },
  });
  if (!def) fail(404, "Workflow not found.");
  const groupId = def.versionGroupId ?? def.id;
  const rows = await prisma.workflowDefinition.findMany({
    where: { OR: [{ versionGroupId: groupId }, { id: groupId }] },
    orderBy: { version: "desc" },
    include: { _count: { select: { instances: true, stages: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    version: r.version,
    name: r.name,
    changeNote: r.changeNote,
    isLatest: !r.supersededAt,
    isActive: r.isActive,
    stages: r._count.stages,
    runningOrFinished: r._count.instances,
    publishedAt: r.createdAt.toISOString(),
    supersededAt: r.supersededAt?.toISOString() ?? null,
  }));
}

export async function compareVersions(aId: string, bId: string) {
  const [a, b] = await Promise.all([
    prisma.workflowDefinition.findUnique({
      where: { id: aId },
      include: { stages: { orderBy: { order: "asc" } } },
    }),
    prisma.workflowDefinition.findUnique({
      where: { id: bId },
      include: { stages: { orderBy: { order: "asc" } } },
    }),
  ]);
  if (!a || !b) fail(404, "One of the versions was not found.");
  const [as, bs] = await Promise.all([withApprovers(a), withApprovers(b)]);
  const names = await prisma.user.findMany({
    where: { id: { in: [...as, ...bs].flatMap((s) => s.approverUserIds ?? []) } },
    select: { id: true, email: true, staff: { select: { fullName: true } } },
  });
  const nm = new Map(names.map((u) => [u.id, u.staff?.fullName ?? u.email]));
  const changes = diffStages(as as VersionStage[], bs as VersionStage[]).map((c) => ({
    ...c,
    fields: c.fields.map((f) =>
      f.field === "approverUserIds"
        ? {
            ...f,
            from: (f.from as string[]).map((id) => nm.get(id) ?? id),
            to: (f.to as string[]).map((id) => nm.get(id) ?? id),
          }
        : f,
    ),
  }));
  return { from: { id: a.id, version: a.version }, to: { id: b.id, version: b.version }, changes };
}

/** The version new requests should start on: newest non-superseded active definition of the same group. */
export async function latestActiveVersion(definitionId: string) {
  const def = await prisma.workflowDefinition.findUnique({
    where: { id: definitionId },
    select: { id: true, versionGroupId: true },
  });
  if (!def) return null;
  const groupId = def.versionGroupId ?? def.id;
  return prisma.workflowDefinition.findFirst({
    where: {
      OR: [{ versionGroupId: groupId }, { id: groupId }],
      supersededAt: null,
      isActive: true,
    },
    orderBy: { version: "desc" },
    include: { stages: { orderBy: { order: "asc" } } },
  });
}

/** A definition with its stages as the designer needs them (including named approvers and evidence). */
export async function definitionForEditing(definitionId: string) {
  const def = await prisma.workflowDefinition.findUnique({
    where: { id: definitionId },
    include: { stages: { orderBy: { order: "asc" } } },
  });
  if (!def) fail(404, "Workflow not found.");
  const stages = await withApprovers(def);
  return {
    id: def.id,
    name: def.name,
    description: def.description,
    category: def.category,
    version: def.version,
    isLatest: !def.supersededAt,
    isActive: def.isActive,
    valueUnit: def.valueUnit,
    changeNote: def.changeNote,
    stages,
  };
}

export async function definitionCatalogue() {
  const rows = await prisma.workflowDefinition.findMany({
    where: { supersededAt: null },
    orderBy: { name: "asc" },
    include: { _count: { select: { stages: true, instances: true } } },
  });
  void audit;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    category: r.category,
    version: r.version,
    isActive: r.isActive,
    stages: r._count.stages,
    requests: r._count.instances,
    valueUnit: r.valueUnit,
  }));
}
