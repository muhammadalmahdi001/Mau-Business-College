// B2 DIR-026 — configure and preview approval thresholds for a workflow.
import { prisma } from "./prisma.js";
import {
  describeBand,
  validateBands,
  applicableStages,
  type ThresholdStage,
} from "./wf-threshold-rules.js";
import { parseSettings } from "./workflow-config-rules.js";
import { approversByStage, fail, ruleStages, toNum, type Actor } from "./wf-common.js";
import { publishVersion, type StageInput } from "./wf-versioning-service.js";
import { assertCapability } from "./capability-matrix-service.js"; // B3 DIR-026/027
import { recordThresholdChange } from "./wf-threshold-history-service.js"; // B3 DIR-026

export async function thresholdConfig(definitionId: string) {
  const def = await prisma.workflowDefinition.findUnique({
    where: { id: definitionId },
    include: { stages: { orderBy: { order: "asc" } } },
  });
  if (!def) fail(404, "Workflow not found.");
  const named = await approversByStage(def.stages.map((s) => s.id));
  const stages = ruleStages(def.stages, named);
  const bands = stages.map((s) => ({
    order: s.order,
    name: s.name,
    approverRole: s.approverRole,
    minAmount: s.minAmount ?? null,
    maxAmount: s.maxAmount ?? null,
    description: describeBand(s),
    namedApprovers: s.approverUserIds?.length ?? 0,
  }));
  return {
    definitionId: def.id,
    name: def.name,
    version: def.version,
    isLatest: !def.supersededAt,
    valueUnit: def.valueUnit ?? "KES",
    bands,
    issues: validateBands(stages),
  };
}

/** Routes an amount through a definition's stages exactly as the engine would. */
export async function previewRoute(definitionId: string, amount: number) {
  const def = await prisma.workflowDefinition.findUnique({
    where: { id: definitionId },
    include: { stages: { orderBy: { order: "asc" } } },
  });
  if (!def) fail(404, "Workflow not found.");
  if (!Number.isFinite(amount) || amount < 0) fail(400, "Enter an amount of zero or more.");
  const stages: ThresholdStage[] = def.stages.map((s) => ({
    order: s.order,
    name: s.name,
    approverRole: s.approverRole as string,
    minAmount: toNum(s.minAmount),
    maxAmount: toNum(s.maxAmount),
  }));
  const route = applicableStages(stages, parseSettings(def.settings), amount);
  return {
    amount,
    unit: def.valueUnit ?? "KES",
    route: route.map((s, i) => ({
      step: i + 1,
      order: s.order,
      name: s.name,
      approverRole: s.approverRole,
      band: describeBand(s),
    })),
    skipped: stages
      .filter((s) => !route.some((r) => r.order === s.order))
      .map((s) => ({ order: s.order, name: s.name, band: describeBand(s) })),
  };
}

export type BandEdit = { order: number; minAmount: number | null; maxAmount: number | null };

/** Saves new bands by publishing a new workflow version (running requests keep the bands they started with). */
export async function saveBands(
  actor: Actor,
  definitionId: string,
  edits: BandEdit[],
  valueUnit: string | undefined,
  changeNote: string,
) {
  await assertCapability(actor, "workflow.thresholds.edit"); // B3 DIR-027
  const def = await prisma.workflowDefinition.findUnique({
    where: { id: definitionId },
    include: { stages: { orderBy: { order: "asc" } } },
  });
  if (!def) fail(404, "Workflow not found.");
  const named = await approversByStage(def.stages.map((s) => s.id));
  const current = ruleStages(def.stages, named);
  const edited = current.map((s) => {
    const e = edits.find((x) => x.order === s.order);
    return {
      ...s,
      minAmount: e ? e.minAmount : (s.minAmount ?? null),
      maxAmount: e ? e.maxAmount : (s.maxAmount ?? null),
    };
  });
  const errors = validateBands(edited).filter((i) => i.severity === "error");
  if (errors.length) fail(400, errors[0].message);
  const stages: StageInput[] = edited.map((s) => ({
    name: s.name,
    approverRole: s.approverRole,
    approverUserIds: s.approverUserIds,
    minAmount: s.minAmount,
    maxAmount: s.maxAmount,
    requiredEvidence: s.requiredEvidence ?? [],
    dueInHours: s.dueInHours ?? null,
    escalateAfterHours: s.escalateAfterHours ?? null,
    escalateToRole: s.escalateToRole ?? null,
    allowResubmit: s.allowResubmit,
    requireDistinctActor: s.requireDistinctActor,
  }));
  const created = await publishVersion(actor, definitionId, {
    stages,
    changeNote,
    valueUnit: valueUnit ?? def.valueUnit,
  });
  await recordThresholdChange(actor, {
    oldDefinitionId: definitionId,
    newDefinitionId: created.id,
    changeNote,
    valueUnit: valueUnit ?? def.valueUnit,
  }); // B3 DIR-026
  return thresholdConfig(created.id);
}
