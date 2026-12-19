// B2 WFL-012 — authorised cancellation of a workflow request.
import { prisma } from "./prisma.js";
import { cancelProblem } from "./wf-resubmission-rules.js";
import {
  WF_ADMIN_ROLES,
  approverUserIds,
  audit,
  fail,
  loadInstance,
  notifyUsers,
  type Actor,
} from "./wf-common.js";
import { appendAction } from "./wf-history-integrity-service.js";
import { assertCapability } from "./capability-matrix-service.js"; // B3 DIR-027

export async function cancelInstance(actor: Actor, instanceId: string, reason: string) {
  const inst = await loadInstance(instanceId);
  if (inst.startedById !== actor.id) await assertCapability(actor, "workflow.cancel_any"); // B3 DIR-027
  const approved = await prisma.workflowStageAction.count({
    where: { instanceId, action: "approve" },
  });
  const problem = cancelProblem({
    status: inst.status,
    actorId: actor.id,
    actorRole: actor.role,
    startedById: inst.startedById,
    approvedStages: approved,
    reason,
    adminRoles: WF_ADMIN_ROLES,
  });
  if (problem)
    fail(
      problem.startsWith("Only") ? 403 : problem.startsWith("This request is already") ? 409 : 400,
      problem,
    );
  const stage = inst.definition.stages.find((s) => s.order === inst.currentStageOrder);
  await prisma.$transaction(async (tx) => {
    await appendAction(tx, {
      instanceId,
      stageOrder: inst.currentStageOrder,
      action: "cancel",
      actedById: actor.id,
      comment: reason,
    });
    await tx.workflowInstance.update({
      where: { id: instanceId },
      data: {
        status: "cancelled",
        completedAt: new Date(),
        dueAt: null,
        cancelledAt: new Date(),
        cancelledById: actor.id,
        cancelReason: reason.trim(),
      },
    });
  });
  if (stage && inst.status === "in_progress") {
    await notifyUsers(
      (await approverUserIds(stage)).filter((id) => id !== actor.id),
      "Request cancelled",
      `"${inst.title}" was cancelled. Nothing more is needed from you.`,
    );
  }
  if (inst.startedById !== actor.id)
    await notifyUsers(
      [inst.startedById],
      "Your request was cancelled",
      `"${inst.title}" was cancelled: ${reason.trim()}`,
    );
  await audit(actor, "CANCELLED", instanceId, { reason });
  return loadInstance(instanceId);
}
