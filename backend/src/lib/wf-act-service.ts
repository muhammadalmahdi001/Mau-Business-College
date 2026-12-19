// B2 WFL-002/003/004/005/007/014 — the one path through which a workflow request is started and decided.
import { prisma } from "./prisma.js";
import { firstOrder, nextOrder } from "./workflow-config-rules.js";
import { firstApplicableOrder, nextApplicableOrder } from "./wf-threshold-rules.js";
import {
  canDecide,
  selfApprovalViolation,
  separationViolation,
  type ActionRow,
} from "./wf-engine-guard-rules.js";
import { statusAfterReject } from "./wf-resubmission-rules.js";
import {
  fail,
  instanceInclude,
  loadInstance,
  nameMap,
  notifyUsers,
  approverUserIds,
  approversByStage,
  settingsOf,
  toNum,
  type Actor,
  type InstanceWithDef,
} from "./wf-common.js";
import { appendAction } from "./wf-history-integrity-service.js";
import { activeDelegatorsFor } from "./wf-delegation-service.js";
import { escalatedRolesFor } from "./wf-escalation-service.js";
import { missingForStage } from "./wf-evidence-service.js";
import { stageEntryFields } from "./wf-deadline-service.js";
import { latestActiveVersion } from "./wf-versioning-service.js";
import { assertDelegateWithinLimit } from "./wf-delegation-limit-service.js"; // B3 DIR-025
import { assertNoChainBypass } from "./wf-chain-integrity-service.js"; // B3 ROOT-030
import { syncPolicyOutcome } from "./wf-policy-service.js"; // B3 DIR-018

export type StartInput = {
  definitionId: string;
  title: string;
  entityType?: string;
  entityId?: string;
  amount?: number | null;
};

/** Starts a request on the newest version of the chosen workflow, picking the first stage that applies to the amount. */
export async function startInstance(actor: Actor, input: StartInput) {
  const definition = await latestActiveVersion(input.definitionId);
  if (!definition) fail(404, "Workflow definition not found or inactive.");
  if (!definition.stages.length) fail(400, "This workflow has no stages defined.");
  const settings = definition.settings
    ? {
        disabledStageOrders: ((definition.settings as { disabledStageOrders?: number[] })
          .disabledStageOrders ?? []) as number[],
      }
    : { disabledStageOrders: [] };
  const stages = definition.stages.map((s) => ({
    order: s.order,
    name: s.name,
    approverRole: s.approverRole as string,
    minAmount: toNum(s.minAmount),
    maxAmount: toNum(s.maxAmount),
  }));
  const amount = input.amount ?? null;
  const first = firstApplicableOrder(stages, settings, amount) ?? firstOrder(stages, settings);
  if (first === null) fail(400, "No stage of this workflow applies to that amount.");
  const stage = definition.stages.find((s) => s.order === first)!;
  const created = await prisma.$transaction(async (tx) => {
    const inst = await tx.workflowInstance.create({
      data: {
        definitionId: definition.id,
        title: input.title.trim(),
        entityType: input.entityType,
        entityId: input.entityId,
        startedById: actor.id,
        currentStageOrder: first,
        amount,
        ...stageEntryFields(stage.dueInHours),
      },
    });
    await appendAction(tx, {
      instanceId: inst.id,
      stageOrder: first,
      action: "start",
      actedById: actor.id,
      comment: amount !== null ? `Started with amount ${amount}` : null,
    });
    return inst;
  });
  const people = await approverUserIds(stage);
  await notifyUsers(
    people.filter((p) => p !== actor.id),
    "Approval needed",
    `"${created.title}" is waiting for you at "${stage.name}".`,
  );
  return loadInstance(created.id);
}

export type ActInput = { action: "approve" | "reject" | "comment"; comment?: string };

/** Everything the act route needs to decide whether the actor may act, and why not. */
export async function permissionFor(actor: Actor, inst: InstanceWithDef) {
  const stage = inst.definition.stages.find((s) => s.order === inst.currentStageOrder);
  if (!stage)
    return {
      stage: null,
      permission: { allowed: false as const, reason: "This workflow has no current stage." },
    };
  const [named, delegators, escalated] = await Promise.all([
    approversByStage([stage.id]).then((m) => m.get(stage.id) ?? []),
    activeDelegatorsFor(actor.id, inst.definitionId),
    escalatedRolesFor(inst.id, stage.order),
  ]);
  const permission = canDecide({
    actor,
    stage: { order: stage.order, name: stage.name, approverRole: stage.approverRole as string },
    namedApproverIds: named,
    delegators,
    escalatedRoles: escalated,
  });
  return { stage, permission };
}

export async function act(actor: Actor, instanceId: string, input: ActInput) {
  const inst = await loadInstance(instanceId);
  if (inst.status === "returned")
    fail(409, "This request was sent back to its starter and is waiting for a resubmission.");
  if (inst.status !== "in_progress") fail(400, `This workflow is already ${inst.status}.`);
  await assertNoChainBypass(actor, inst.id); // B3 ROOT-030
  const { stage, permission } = await permissionFor(actor, inst);
  if (!stage) fail(400, "This workflow has no current stage.");
  const decides = input.action === "approve" || input.action === "reject";

  // A comment is a note on the record, so any participant may add one; deciding needs permission.
  let onBehalfOfId: string | undefined;
  if (decides) {
    if (!permission.allowed) fail(403, permission.reason);
    onBehalfOfId = permission.via === "delegate" ? permission.onBehalfOfId : undefined;
    if (onBehalfOfId)
      await assertDelegateWithinLimit({
        delegatorId: onBehalfOfId,
        delegateId: actor.id,
        instanceId: inst.id,
        definitionId: inst.definitionId,
        category: inst.definition.category,
        amount: toNum(inst.amount),
      }); // B3 DIR-025
    const self = selfApprovalViolation({
      actorId: actor.id,
      onBehalfOfId,
      startedById: inst.startedById,
      action: input.action,
    });
    if (self) fail(403, self);
    const history = await prisma.workflowStageAction.findMany({
      where: { instanceId: inst.id },
      orderBy: [{ actedAt: "asc" }, { seq: "asc" }],
    });
    const sod = separationViolation({
      actorId: actor.id,
      onBehalfOfId,
      stage: {
        order: stage.order,
        name: stage.name,
        approverRole: stage.approverRole as string,
        requireDistinctActor: stage.requireDistinctActor,
      },
      actions: history as ActionRow[],
    });
    if (sod) fail(403, sod);
    if (input.action === "reject" && (input.comment ?? "").trim().length < 5)
      fail(400, "Say why you are rejecting this request.");
    if (input.action === "approve") {
      const missing = await missingForStage(inst.id, stage);
      if (missing.length)
        fail(409, `Attach the required evidence before approving: ${missing.join(", ")}.`);
    }
  } else {
    const isParticipant = actor.id === inst.startedById || permission.allowed;
    if (!isParticipant) fail(403, "Only the requester or an approver can comment on this request.");
  }

  const settings = settingsOf(inst);
  const stagesLite = inst.definition.stages.map((s) => ({
    order: s.order,
    name: s.name,
    approverRole: s.approverRole as string,
    minAmount: toNum(s.minAmount),
    maxAmount: toNum(s.maxAmount),
  }));
  const amount = toNum(inst.amount);

  const updated = await prisma.$transaction(async (tx) => {
    await appendAction(tx, {
      instanceId: inst.id,
      stageOrder: stage.order,
      action: input.action,
      actedById: actor.id,
      comment: input.comment,
      onBehalfOfId,
    });
    if (input.action === "comment") return inst;
    if (input.action === "reject") {
      const status = statusAfterReject(stage.allowResubmit);
      return tx.workflowInstance.update({
        where: { id: inst.id },
        data:
          status === "rejected"
            ? { status, completedAt: new Date(), dueAt: null }
            : { status, dueAt: null },
        include: instanceInclude,
      });
    }
    const upcoming =
      nextApplicableOrder(stagesLite, settings, amount, stage.order) ??
      (amount === null ? nextOrder(stagesLite, settings, stage.order) : null);
    if (upcoming === null)
      return tx.workflowInstance.update({
        where: { id: inst.id },
        data: { status: "approved", completedAt: new Date(), dueAt: null },
        include: instanceInclude,
      });
    const next = inst.definition.stages.find((s) => s.order === upcoming)!;
    return tx.workflowInstance.update({
      where: { id: inst.id },
      data: { currentStageOrder: upcoming, ...stageEntryFields(next.dueInHours) },
      include: instanceInclude,
    });
  });

  if (input.action === "approve" && updated.status === "in_progress") {
    const next = updated.definition.stages.find((s) => s.order === updated.currentStageOrder);
    if (next)
      await notifyUsers(
        await approverUserIds(next),
        "Approval needed",
        `"${updated.title}" moved to "${next.name}" and is waiting for you.`,
      );
  }
  if (input.action === "reject" && updated.status === "returned") {
    await notifyUsers(
      [inst.startedById],
      "Request sent back",
      `"${inst.title}" was sent back at "${stage.name}". ${input.comment ?? ""}`.trim(),
    );
  }
  if (updated.status === "approved" || updated.status === "rejected") {
    await applyFinalSideEffects(actor, updated);
    await notifyUsers(
      [inst.startedById],
      `Request ${updated.status}`,
      `"${inst.title}" was ${updated.status}.`,
    );
  }
  return caseSummary(updated.id);
}

/** Effects on the records a workflow drives. Only a FINAL decision reaches them (a "returned" request has not been decided). */
export async function applyFinalSideEffects(actor: Actor, inst: InstanceWithDef) {
  if (inst.entityType === "policy") await syncPolicyOutcome(inst.id, inst.status); // B3 DIR-018
  await prisma.executiveDecision.updateMany({
    where: { workflowInstanceId: inst.id },
    data: {
      status: inst.status === "approved" ? "resolved" : "dismissed",
      resolvedAt: new Date(),
      outcome: inst.status === "approved" ? "Approved via workflow." : "Rejected via workflow.",
    },
  });
  if (inst.status === "approved" && inst.entityType === "programme" && inst.entityId) {
    const programme = await prisma.programme
      .update({
        where: { id: inst.entityId },
        data: { approvalStatus: "accredited", version: { increment: 1 } },
      })
      .catch(() => null);
    if (programme) {
      await prisma.auditLog.create({
        data: {
          userId: actor.id,
          action: "PROGRAMME_CHANGED",
          entityType: "Programme",
          entityId: programme.id,
          metadata: {
            programmeNewVersion: programme.version,
            changes: { approvalStatus: "accredited" },
            viaWorkflowInstanceId: inst.id,
          },
        },
      });
    }
  }
}

/** Instances the caller can decide right now (named, role, delegated, escalated). */
export async function mineToAct(actor: Actor) {
  const open = await prisma.workflowInstance.findMany({
    where: { status: "in_progress" },
    include: instanceInclude,
    orderBy: { startedAt: "asc" },
    take: 500,
  });
  const out: InstanceWithDef[] = [];
  for (const inst of open) {
    if (inst.startedById === actor.id) continue; // never shown as "yours to decide"
    const { permission } = await permissionFor(actor, inst);
    if (permission.allowed) out.push(inst);
  }
  return out;
}

export async function caseSummary(instanceId: string) {
  const inst = await loadInstance(instanceId);
  const names = await nameMap([inst.startedById]);
  const stage = inst.definition.stages.find((s) => s.order === inst.currentStageOrder);
  return {
    id: inst.id,
    title: inst.title,
    status: inst.status,
    workflow: inst.definition.name,
    version: inst.definition.version,
    entityType: inst.entityType,
    entityId: inst.entityId,
    amount: toNum(inst.amount),
    startedById: inst.startedById,
    startedByName: names.get(inst.startedById) ?? "Unknown user",
    startedAt: inst.startedAt.toISOString(),
    completedAt: inst.completedAt?.toISOString() ?? null,
    currentStageOrder: inst.currentStageOrder,
    currentStageName: stage?.name ?? null,
    dueAt: inst.dueAt?.toISOString() ?? null,
    overdueAt: inst.overdueAt?.toISOString() ?? null,
    escalationLevel: inst.escalationLevel,
    resubmitCount: inst.resubmitCount,
    cancelReason: inst.cancelReason,
    reverseReason: inst.reverseReason,
  };
}
