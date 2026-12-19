// B3 WFL-013 — post compensating actions to the modules downstream of a reversed approval, retryable from a follow-up queue.
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";
import {
  KIND_LABEL,
  kindOf,
  manualNoteProblem,
  planCompensation,
  retryProblem,
  type CompensationKind,
  type Plan,
} from "./wf-compensation-dispatch-rules.js";
import { audit, fail, nameMap, notifyUsers, type Actor } from "./wf-common.js";

type Outcome = {
  status: "applied" | "failed" | "not_required" | "pending";
  explanation: string;
  error?: string;
  detail?: Record<string, unknown>;
};

async function statusOf(kind: CompensationKind, id: string): Promise<string | null> {
  switch (kind) {
    case "leave_request":
      return (
        (await prisma.hrLeaveRequest.findUnique({ where: { id }, select: { status: true } }))
          ?.status ?? null
      );
    case "admission_offer":
      return (
        (await prisma.admOffer.findUnique({ where: { id }, select: { status: true } }))?.status ??
        null
      );
    case "hr_renewal":
      return (
        (await prisma.hrRenewal.findUnique({ where: { id }, select: { status: true } }))?.status ??
        null
      );
    case "security_exception":
      return (
        (await prisma.govSecurityException.findUnique({ where: { id }, select: { status: true } }))
          ?.status ?? null
      );
    case "board_pack":
      return (
        (await prisma.govBoardPack.findUnique({ where: { id }, select: { status: true } }))
          ?.status ?? null
      );
    case "policy":
      return (
        (await prisma.wfPolicy.findUnique({ where: { id }, select: { status: true } }))?.status ??
        null
      );
  }
}

async function applyUndo(
  actor: Actor,
  kind: CompensationKind,
  id: string,
  target: string,
  instanceId: string,
): Promise<void> {
  const note = `Reversed with workflow request ${instanceId}`;
  switch (kind) {
    case "leave_request":
      await prisma.hrLeaveRequest.update({
        where: { id },
        data: { status: target, decidedById: actor.id, decidedAt: new Date(), decisionNote: note },
      });
      return;
    case "admission_offer":
      await prisma.admOffer.update({
        where: { id },
        data: { status: target, withdrawnReason: note, respondedAt: new Date() },
      });
      return;
    case "hr_renewal":
      await prisma.hrRenewal.update({
        where: { id },
        data: { status: target, decidedById: actor.id, decidedAt: new Date(), decisionNote: note },
      });
      return;
    case "security_exception":
      await prisma.govSecurityException.update({
        where: { id },
        data: { status: target, decidedById: actor.id, decidedAt: new Date(), decisionNote: note },
      });
      return;
    case "board_pack":
      await prisma.govBoardPack.update({ where: { id }, data: { status: target } });
      return;
    case "policy":
      await prisma.$transaction([
        prisma.wfPolicy.update({
          where: { id },
          data: { status: target, publishedAt: null, publishedById: null },
        }),
        prisma.wfPolicyEvent.create({
          data: { policyId: id, action: "reversed", note, actorId: actor.id },
        }),
      ]);
      return;
  }
}

async function runOne(
  actor: Actor,
  kind: CompensationKind,
  entityId: string,
  instanceId: string,
): Promise<{ plan: Plan; outcome: Outcome }> {
  const status = await statusOf(kind, entityId);
  if (status === null)
    return {
      plan: { action: "manual", explanation: "The record no longer exists." },
      outcome: {
        status: "failed",
        explanation: "The record no longer exists.",
        error: "missing record",
      },
    };
  const plan = planCompensation(kind, status);
  if (plan.action === "skip")
    return { plan, outcome: { status: "not_required", explanation: plan.explanation } };
  if (plan.action === "manual")
    return {
      plan,
      outcome: { status: "failed", explanation: plan.explanation, error: "needs a person" },
    };
  try {
    await applyUndo(actor, kind, entityId, plan.target, instanceId);
    return {
      plan,
      outcome: {
        status: "applied",
        explanation: plan.explanation,
        detail: { from: status, to: plan.target },
      },
    };
  } catch (e) {
    return {
      plan,
      outcome: {
        status: "failed",
        explanation: "The change could not be saved.",
        error: (e as Error).message,
      },
    };
  }
}

/** Run after a reversal: one idempotent row per instance and kind. Safe to call twice. */
export async function dispatchCompensations(
  actor: Actor,
  inst: {
    id: string;
    title: string;
    entityType: string | null;
    entityId: string | null;
    startedById: string;
  },
) {
  const kind = kindOf(inst.entityType);
  if (!kind || !inst.entityId) return [];
  const existing = await prisma.wfCompensationRetry.findUnique({
    where: { instanceId_kind: { instanceId: inst.id, kind } },
  });
  if (existing && ["applied", "not_required", "handled_manually"].includes(existing.status))
    return [existing];
  const { outcome } = await runOne(actor, kind, inst.entityId, inst.id);
  const data = {
    status: outcome.status,
    explanation: outcome.explanation,
    lastError: outcome.error ?? null,
    detail: (outcome.detail ?? {}) as Prisma.InputJsonValue,
    attempts: { increment: 1 },
    lastAttemptAt: new Date(),
    resolvedAt:
      outcome.status === "applied" || outcome.status === "not_required" ? new Date() : null,
  };
  const row = await prisma.wfCompensationRetry.upsert({
    where: { instanceId_kind: { instanceId: inst.id, kind } },
    update: data,
    create: {
      instanceId: inst.id,
      kind,
      entityType: inst.entityType ?? "",
      entityId: inst.entityId,
      requestedById: actor.id,
      ...data,
      attempts: 1,
    },
  });
  if (outcome.status === "failed")
    await notifyUsers(
      [actor.id],
      "Reversal needs follow-up",
      `The ${KIND_LABEL[kind].toLowerCase()} behind "${inst.title}" was not fully undone. Open the reversal follow-up queue.`,
    );
  await audit(actor, "COMPENSATION_DISPATCHED", inst.id, { kind, status: outcome.status });
  return [row];
}

export async function followUpQueue(status?: string) {
  const rows = await prisma.wfCompensationRetry.findMany({
    where: status === "open" ? { status: { in: ["failed", "pending"] } } : status ? { status } : {},
    orderBy: [{ updatedAt: "desc" }],
    take: 200,
  });
  const insts = await prisma.workflowInstance.findMany({
    where: { id: { in: rows.map((r) => r.instanceId) } },
    select: { id: true, title: true, reverseReason: true, reversedAt: true },
  });
  const byId = new Map(insts.map((i) => [i.id, i]));
  const names = await nameMap(rows.flatMap((r) => [r.requestedById, r.resolvedById]));
  return rows.map((r) => ({
    id: r.id,
    instanceId: r.instanceId,
    request: byId.get(r.instanceId)?.title ?? "Workflow request",
    reason: byId.get(r.instanceId)?.reverseReason ?? "",
    reversedAt: byId.get(r.instanceId)?.reversedAt?.toISOString() ?? null,
    kind: r.kind,
    kindLabel: KIND_LABEL[r.kind as CompensationKind] ?? r.kind,
    status: r.status,
    attempts: r.attempts,
    explanation: r.explanation ?? "",
    lastError: r.lastError,
    requestedBy: names.get(r.requestedById) ?? "Unknown user",
    resolvedBy: r.resolvedById ? (names.get(r.resolvedById) ?? "Unknown user") : null,
    resolvedNote: r.resolvedNote,
    updatedAt: r.updatedAt.toISOString(),
    canRetry: retryProblem({ status: r.status, attempts: r.attempts }) === null,
  }));
}

export async function retryCompensation(actor: Actor, id: string) {
  const row = await prisma.wfCompensationRetry.findUnique({ where: { id } });
  if (!row) fail(404, "Follow-up item not found.");
  const problem = retryProblem({ status: row.status, attempts: row.attempts });
  if (problem) fail(409, problem);
  const kind = kindOf(row.entityType);
  if (!kind) fail(400, "This kind of record cannot be undone from here.");
  const { outcome } = await runOne(actor, kind, row.entityId, row.instanceId);
  const updated = await prisma.wfCompensationRetry.update({
    where: { id },
    data: {
      status: outcome.status,
      explanation: outcome.explanation,
      lastError: outcome.error ?? null,
      detail: (outcome.detail ?? {}) as Prisma.InputJsonValue,
      attempts: { increment: 1 },
      lastAttemptAt: new Date(),
      resolvedAt:
        outcome.status === "applied" || outcome.status === "not_required" ? new Date() : null,
      resolvedById:
        outcome.status === "applied" || outcome.status === "not_required" ? actor.id : null,
    },
  });
  await audit(actor, "COMPENSATION_RETRIED", row.instanceId, {
    kind: row.kind,
    status: outcome.status,
  });
  return updated;
}

export async function markHandled(actor: Actor, id: string, note: string) {
  const row = await prisma.wfCompensationRetry.findUnique({ where: { id } });
  if (!row) fail(404, "Follow-up item not found.");
  if (["applied", "not_required", "handled_manually"].includes(row.status))
    fail(409, "This follow-up is already closed.");
  const bad = manualNoteProblem(note);
  if (bad) fail(400, bad);
  const out = await prisma.wfCompensationRetry.update({
    where: { id },
    data: {
      status: "handled_manually",
      resolvedAt: new Date(),
      resolvedById: actor.id,
      resolvedNote: note.trim(),
    },
  });
  await audit(actor, "COMPENSATION_HANDLED_MANUALLY", row.instanceId, { kind: row.kind });
  return out;
}

export async function followUpSummary() {
  const grouped = await prisma.wfCompensationRetry.groupBy({
    by: ["status"],
    _count: { _all: true },
  });
  const count = (s: string) => grouped.find((g) => g.status === s)?._count._all ?? 0;
  return {
    open: count("failed") + count("pending"),
    applied: count("applied"),
    skipped: count("not_required"),
    byHand: count("handled_manually"),
  };
}
