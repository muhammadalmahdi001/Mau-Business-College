// B2 — one call that returns everything the case view needs.
import { prisma } from "./prisma.js";
import {
  WF_ADMIN_ROLES,
  approversByStage,
  nameMap,
  ruleStages,
  type Actor,
  loadInstance,
} from "./wf-common.js";
import { caseSummary, permissionFor } from "./wf-act-service.js";
import { compensationsFor } from "./wf-compensation-service.js";
import { escalationsFor } from "./wf-escalation-service.js";
import { evidenceChecklist, listEvidence } from "./wf-evidence-service.js";
import { historyFor, verifyInstance } from "./wf-history-integrity-service.js";
import { cancelProblem } from "./wf-resubmission-rules.js";
import { describeDue } from "./wf-deadline-rules.js";

export async function fullCase(actor: Actor, instanceId: string) {
  const inst = await loadInstance(instanceId);
  const [
    summary,
    history,
    evidence,
    checklist,
    escalations,
    compensations,
    integrity,
    named,
    perm,
  ] = await Promise.all([
    caseSummary(instanceId),
    historyFor(instanceId),
    listEvidence(instanceId),
    evidenceChecklist(instanceId),
    escalationsFor(instanceId),
    compensationsFor(instanceId),
    verifyInstance(instanceId),
    approversByStage(inst.definition.stages.map((s) => s.id)),
    permissionFor(actor, inst),
  ]);
  const people = await nameMap([...named.values()].flat());
  const stages = ruleStages(inst.definition.stages, named).map((s) => ({
    order: s.order,
    name: s.name,
    approverRole: s.approverRole,
    minAmount: s.minAmount ?? null,
    maxAmount: s.maxAmount ?? null,
    dueInHours: s.dueInHours ?? null,
    escalateToRole: s.escalateToRole ?? null,
    requiredEvidence: s.requiredEvidence ?? [],
    namedApprovers: (s.approverUserIds ?? []).map((id) => people.get(id) ?? "Unknown user"),
    state:
      s.order === inst.currentStageOrder && inst.status === "in_progress"
        ? "current"
        : history.some((h) => h.stageOrder === s.order && h.action === "approve")
          ? "approved"
          : "waiting",
  }));
  const approved = history.filter((h) => h.action === "approve").length;
  const cancelBlocked = cancelProblem({
    status: inst.status,
    actorId: actor.id,
    actorRole: actor.role,
    startedById: inst.startedById,
    approvedStages: approved,
    reason: "placeholder reason",
    adminRoles: WF_ADMIN_ROLES,
  });
  const delegationRows = await prisma.wfDelegation.count({
    where: { toUserId: actor.id, revokedAt: null, endsAt: { gte: new Date() } },
  });
  return {
    summary,
    dueText: describeDue(inst.dueAt, new Date()),
    stages,
    history,
    evidence,
    checklist,
    escalations,
    compensations,
    integrity,
    you: {
      canDecide:
        inst.status === "in_progress" && inst.startedById !== actor.id && perm.permission.allowed,
      cannotDecideBecause:
        inst.status !== "in_progress"
          ? `This request is ${inst.status}.`
          : inst.startedById === actor.id
            ? "You started this request, so someone else must decide it."
            : perm.permission.allowed
              ? null
              : perm.permission.reason,
      actingForDelegator: perm.permission.allowed && perm.permission.via === "delegate",
      canCancel: cancelBlocked === null,
      canReverse:
        inst.status === "approved" && (WF_ADMIN_ROLES as readonly string[]).includes(actor.role),
      canResubmit: inst.status === "returned" && inst.startedById === actor.id,
      hasDelegations: delegationRows > 0,
    },
  };
}

/** Requests the actor started, newest first — gives starters a way back into their own case. */
export async function myRequests(actor: Actor) {
  const rows = await prisma.workflowInstance.findMany({
    where: { startedById: actor.id },
    include: { definition: { select: { name: true } } },
    orderBy: { startedAt: "desc" },
    take: 100,
  });
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    workflow: r.definition.name,
    status: r.status,
    startedAt: r.startedAt.toISOString(),
    amount: r.amount === null ? null : Number(r.amount),
  }));
}

/** Searchable list of all requests for the administrator case view. */
export async function searchRequests(status?: string, text?: string) {
  const rows = await prisma.workflowInstance.findMany({
    where: {
      ...(status ? { status } : {}),
      ...(text ? { title: { contains: text, mode: "insensitive" as const } } : {}),
    },
    include: { definition: { select: { name: true } } },
    orderBy: { startedAt: "desc" },
    take: 100,
  });
  const names = await nameMap(rows.map((r) => r.startedById));
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    workflow: r.definition.name,
    status: r.status,
    startedByName: names.get(r.startedById) ?? "Unknown user",
    startedAt: r.startedAt.toISOString(),
  }));
}
