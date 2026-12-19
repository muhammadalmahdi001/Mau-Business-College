// B2 WFL-006 — a rejected request returns to its starter, who fixes it and resubmits.
import { prisma } from "./prisma.js";
import { firstOrder } from "./workflow-config-rules.js";
import { firstApplicableOrder } from "./wf-threshold-rules.js";
import { resubmitProblem } from "./wf-resubmission-rules.js";
import {
  approverUserIds,
  fail,
  instanceInclude,
  loadInstance,
  nameMap,
  notifyUsers,
  settingsOf,
  toNum,
  type Actor,
} from "./wf-common.js";
import { appendAction } from "./wf-history-integrity-service.js";
import { stageEntryFields } from "./wf-deadline-service.js";

export async function returnedToMe(actor: Actor) {
  const rows = await prisma.workflowInstance.findMany({
    where: { status: "returned", startedById: actor.id },
    include: instanceInclude,
    orderBy: { startedAt: "desc" },
    take: 100,
  });
  const out = [];
  for (const inst of rows) {
    const lastReject = await prisma.workflowStageAction.findFirst({
      where: { instanceId: inst.id, action: "reject" },
      orderBy: [{ actedAt: "desc" }],
    });
    const names = await nameMap([lastReject?.actedById]);
    const stage = inst.definition.stages.find(
      (s) => s.order === (lastReject?.stageOrder ?? inst.currentStageOrder),
    );
    out.push({
      id: inst.id,
      title: inst.title,
      workflow: inst.definition.name,
      amount: toNum(inst.amount),
      returnedAtStage: stage?.name ?? "",
      returnedBy: lastReject ? (names.get(lastReject.actedById) ?? "An approver") : "An approver",
      reason: lastReject?.comment ?? "",
      returnedAt: lastReject?.actedAt.toISOString() ?? null,
      resubmitCount: inst.resubmitCount,
    });
  }
  return out;
}

export type ResubmitInput = { note: string; amount?: number | null };

/** Back to the first stage that applies (to the possibly revised amount); counts as a new cycle for separation of duties. */
export async function resubmit(actor: Actor, instanceId: string, input: ResubmitInput) {
  const inst = await loadInstance(instanceId);
  const problem = resubmitProblem({
    status: inst.status,
    actorId: actor.id,
    startedById: inst.startedById,
    resubmitCount: inst.resubmitCount,
    note: input.note,
  });
  if (problem) fail(inst.status !== "returned" ? 409 : 403, problem);
  const amount = input.amount === undefined ? toNum(inst.amount) : input.amount;
  const stages = inst.definition.stages.map((s) => ({
    order: s.order,
    name: s.name,
    approverRole: s.approverRole as string,
    minAmount: toNum(s.minAmount),
    maxAmount: toNum(s.maxAmount),
  }));
  const settings = settingsOf(inst);
  const first = firstApplicableOrder(stages, settings, amount) ?? firstOrder(stages, settings);
  if (first === null) fail(400, "No stage of this workflow applies to that amount.");
  const stage = inst.definition.stages.find((s) => s.order === first)!;
  await prisma.$transaction(async (tx) => {
    await appendAction(tx, {
      instanceId: inst.id,
      stageOrder: first,
      action: "resubmit",
      actedById: actor.id,
      comment: input.note,
    });
    await tx.workflowInstance.update({
      where: { id: inst.id },
      data: {
        status: "in_progress",
        currentStageOrder: first,
        amount,
        resubmitCount: { increment: 1 },
        ...stageEntryFields(stage.dueInHours),
      },
    });
  });
  await notifyUsers(
    (await approverUserIds(stage)).filter((id) => id !== actor.id),
    "Approval needed (resubmitted)",
    `"${inst.title}" was resubmitted and is waiting for you at "${stage.name}".`,
  );
  return loadInstance(inst.id);
}
