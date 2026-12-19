// B2 WFL-013 — reverse an approved request and undo what its approval did.
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";
import { reverseProblem } from "./wf-resubmission-rules.js";
import {
  WF_ADMIN_ROLES,
  audit,
  fail,
  loadInstance,
  nameMap,
  notifyUsers,
  type Actor,
  type InstanceWithDef,
} from "./wf-common.js";
import { appendAction } from "./wf-history-integrity-service.js";
import { assertCapability } from "./capability-matrix-service.js"; // B3 DIR-027
import { dispatchCompensations } from "./wf-compensation-dispatch-service.js"; // B3 WFL-013

type CompensatorResult = {
  kind: string;
  status: "applied" | "failed" | "not_required";
  detail: Record<string, unknown>;
};

/** Undo for a programme approval: back to "pending" with a new version and an audit row, like the forward path. */
async function compensateProgramme(
  actor: Actor,
  inst: InstanceWithDef,
): Promise<CompensatorResult> {
  if (inst.entityType !== "programme" || !inst.entityId)
    return { kind: "programme", status: "not_required", detail: {} };
  const before = await prisma.programme.findUnique({
    where: { id: inst.entityId },
    select: { id: true, approvalStatus: true },
  });
  if (!before)
    return {
      kind: "programme",
      status: "failed",
      detail: { reason: "The programme no longer exists." },
    };
  if (before.approvalStatus !== "accredited")
    return {
      kind: "programme",
      status: "not_required",
      detail: { reason: `Programme is already "${before.approvalStatus}".` },
    };
  const programme = await prisma.programme.update({
    where: { id: before.id },
    data: { approvalStatus: "pending", version: { increment: 1 } },
  });
  await prisma.auditLog.create({
    data: {
      userId: actor.id,
      action: "PROGRAMME_CHANGED",
      entityType: "Programme",
      entityId: programme.id,
      metadata: {
        programmeNewVersion: programme.version,
        changes: { approvalStatus: "pending" },
        reversedWorkflowInstanceId: inst.id,
      },
    },
  });
  return {
    kind: "programme",
    status: "applied",
    detail: { approvalStatus: "pending", version: programme.version },
  };
}

/** Undo for an executive decision resolved by the workflow: reopen it. */
async function compensateExecutiveDecision(inst: InstanceWithDef): Promise<CompensatorResult> {
  const decision = await prisma.executiveDecision.findUnique({
    where: { workflowInstanceId: inst.id },
    select: { id: true, status: true },
  });
  if (!decision) return { kind: "executive_decision", status: "not_required", detail: {} };
  await prisma.executiveDecision.update({
    where: { id: decision.id },
    data: { status: "open", resolvedAt: null, outcome: "Approval reversed; decision reopened." },
  });
  return { kind: "executive_decision", status: "applied", detail: { decisionId: decision.id } };
}

export async function reverseInstance(actor: Actor, instanceId: string, reason: string) {
  await assertCapability(actor, "workflow.reverse"); // B3 DIR-027
  const inst = await loadInstance(instanceId);
  const problem = reverseProblem({
    status: inst.status,
    actorRole: actor.role,
    reason,
    adminRoles: WF_ADMIN_ROLES,
  });
  if (problem) fail(problem.startsWith("Only the Principal") ? 403 : 409, problem);
  const results: CompensatorResult[] = [];
  for (const run of [
    () => compensateProgramme(actor, inst),
    () => compensateExecutiveDecision(inst),
  ]) {
    try {
      results.push(await run());
    } catch (e) {
      results.push({ kind: "unknown", status: "failed", detail: { error: (e as Error).message } });
    }
  }
  const failed = results.filter((r) => r.status === "failed");
  await prisma.$transaction(async (tx) => {
    for (const r of results.filter((x) => x.status !== "not_required")) {
      await tx.wfCompensation.create({
        data: {
          instanceId,
          kind: r.kind,
          status: r.status,
          detail: r.detail as Prisma.InputJsonValue,
          requestedById: actor.id,
          appliedAt: r.status === "applied" ? new Date() : null,
        },
      });
    }
    await appendAction(tx, {
      instanceId,
      stageOrder: inst.currentStageOrder,
      action: "reverse",
      actedById: actor.id,
      comment: reason,
    });
    await tx.workflowInstance.update({
      where: { id: instanceId },
      data: {
        status: "reversed",
        reversedAt: new Date(),
        reversedById: actor.id,
        reverseReason: reason.trim(),
      },
    });
  });
  await notifyUsers(
    [inst.startedById],
    "Approval reversed",
    `The approval of "${inst.title}" was reversed: ${reason.trim()}`,
  );
  await audit(actor, "REVERSED", instanceId, { reason, results });
  const downstream = await dispatchCompensations(actor, inst).catch(() => []); // B3 WFL-013
  const downstreamOpen = downstream.some((d) => d.status === "failed" || d.status === "pending");
  return {
    instanceId,
    status: "reversed",
    compensations: results,
    downstream,
    needsAttention: failed.length > 0 || downstreamOpen,
  };
}

export async function compensationsFor(instanceId: string) {
  const rows = await prisma.wfCompensation.findMany({
    where: { instanceId },
    orderBy: { createdAt: "asc" },
  });
  const names = await nameMap(rows.map((r) => r.requestedById));
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    status: r.status,
    detail: r.detail,
    requestedByName: names.get(r.requestedById) ?? "Unknown user",
    at: r.createdAt.toISOString(),
  }));
}
