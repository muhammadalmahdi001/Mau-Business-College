// B2 WFL-007 — evidence that must accompany an approval.
import { prisma } from "./prisma.js";
import { missingEvidence, parseRequiredEvidence } from "./wf-engine-guard-rules.js";
import { fail, isWfAdmin, loadInstance, nameMap, type Actor } from "./wf-common.js";
import { approversByStage } from "./wf-common.js";
import { activeDelegatorsFor } from "./wf-delegation-service.js";

export type NewEvidence = {
  label: string;
  fileName?: string | null;
  assetId?: string | null;
  url?: string | null;
  note?: string | null;
};

async function mayAttach(actor: Actor, instanceId: string) {
  const inst = await loadInstance(instanceId);
  const stage = inst.definition.stages.find((s) => s.order === inst.currentStageOrder);
  if (inst.status !== "in_progress" && inst.status !== "returned")
    fail(409, `This request is already ${inst.status}; evidence can no longer be added.`);
  const starter = inst.startedById === actor.id;
  let approver = false;
  if (stage) {
    const named = (await approversByStage([stage.id])).get(stage.id) ?? [];
    const delegators = await activeDelegatorsFor(actor.id, inst.definitionId);
    approver =
      named.includes(actor.id) ||
      (!named.length && stage.approverRole === actor.role) ||
      delegators.length > 0;
  }
  if (!starter && !approver && !isWfAdmin(actor.role))
    fail(
      403,
      "Only the person who started the request, its approvers or an administrator can add evidence.",
    );
  return { inst, stage };
}

export async function addEvidence(actor: Actor, instanceId: string, input: NewEvidence) {
  const { inst, stage } = await mayAttach(actor, instanceId);
  const label = input.label.trim();
  if (!label) fail(400, "Say what this evidence is.");
  if (!input.assetId && !input.url && !input.note?.trim())
    fail(400, "Attach a file, a link or a note.");
  if (input.url && !/^https?:\/\//i.test(input.url))
    fail(400, "A link must start with http:// or https://.");
  const stageOrder = stage?.order ?? inst.currentStageOrder;
  // A fresh item for a label replaces the previous one; the old one stays on record as superseded.
  const previous = await prisma.wfEvidence.findMany({
    where: {
      instanceId,
      stageOrder,
      label: { equals: label, mode: "insensitive" },
      supersededAt: null,
    },
  });
  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.wfEvidence.create({
      data: {
        instanceId,
        stageOrder,
        label,
        fileName: input.fileName ?? null,
        assetId: input.assetId ?? null,
        url: input.url ?? null,
        note: input.note?.trim() || null,
        addedById: actor.id,
      },
    });
    if (previous.length)
      await tx.wfEvidence.updateMany({
        where: { id: { in: previous.map((p) => p.id) } },
        data: { supersededAt: new Date(), supersededById: created.id },
      });
    return created;
  });
  return row;
}

export async function removeEvidence(actor: Actor, evidenceId: string) {
  const row = await prisma.wfEvidence.findUnique({ where: { id: evidenceId } });
  if (!row) fail(404, "Evidence not found.");
  if (row.addedById !== actor.id && !isWfAdmin(actor.role))
    fail(403, "Only the person who added it, or an administrator, can withdraw it.");
  if (row.supersededAt) fail(409, "This item was already withdrawn.");
  // Never deleted: withdrawn evidence stays visible as superseded.
  return prisma.wfEvidence.update({
    where: { id: evidenceId },
    data: { supersededAt: new Date(), supersededById: actor.id },
  });
}

export async function listEvidence(instanceId: string) {
  const rows = await prisma.wfEvidence.findMany({
    where: { instanceId },
    orderBy: { createdAt: "asc" },
  });
  const names = await nameMap(rows.map((r) => r.addedById));
  return rows.map((r) => ({
    id: r.id,
    stageOrder: r.stageOrder,
    label: r.label,
    fileName: r.fileName,
    assetId: r.assetId,
    url: r.url,
    note: r.note,
    addedByName: names.get(r.addedById) ?? "Unknown user",
    addedAt: r.createdAt.toISOString(),
    live: !r.supersededAt,
  }));
}

/** Checklist for the current stage: each required item and whether live evidence covers it. */
export async function evidenceChecklist(instanceId: string) {
  const inst = await loadInstance(instanceId);
  const stage = inst.definition.stages.find((s) => s.order === inst.currentStageOrder);
  if (!stage) return { stageOrder: inst.currentStageOrder, items: [], missing: [] as string[] };
  const evidence = await prisma.wfEvidence.findMany({
    where: { instanceId, stageOrder: stage.order },
  });
  const required = parseRequiredEvidence(stage.requiredEvidence);
  const missing = missingEvidence(
    {
      order: stage.order,
      name: stage.name,
      approverRole: stage.approverRole as string,
      requiredEvidence: required,
    },
    evidence,
  );
  return {
    stageOrder: stage.order,
    items: required.map((r) => ({
      label: r.label,
      required: r.required,
      provided: !missing.includes(r.label),
    })),
    missing,
  };
}

/** Used by the act service: labels still missing for the stage about to be decided. */
export async function missingForStage(
  instanceId: string,
  stage: {
    id?: string;
    order: number;
    name: string;
    approverRole: string;
    requiredEvidence: unknown;
  },
) {
  const required = parseRequiredEvidence(stage.requiredEvidence);
  if (!required.length) return [];
  const evidence = await prisma.wfEvidence.findMany({
    where: { instanceId, stageOrder: stage.order, supersededAt: null },
  });
  return missingEvidence(
    {
      order: stage.order,
      name: stage.name,
      approverRole: stage.approverRole,
      requiredEvidence: required,
    },
    evidence,
  );
}
