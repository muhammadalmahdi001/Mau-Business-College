// B2 WFL-010 — append-only, hash-chained decision history.
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";
import { hashAction, verifyChain, type HistoryRow } from "./wf-history-rules.js";
import { fail, isWfAdmin, nameMap, type Actor } from "./wf-common.js";

type Tx = Prisma.TransactionClient;

export type NewAction = {
  instanceId: string;
  stageOrder: number;
  action: string;
  actedById: string;
  comment?: string | null;
  onBehalfOfId?: string | null;
};

/**
 * Writes one history row chained to the previous one. Must run inside a transaction: the instance row is locked
 * so two simultaneous decisions cannot both take the same sequence number.
 */
export async function appendAction(tx: Tx, data: NewAction) {
  await tx.$queryRaw`SELECT "id" FROM "WorkflowInstance" WHERE "id" = ${data.instanceId} FOR UPDATE`;
  const last = await tx.workflowStageAction.findFirst({
    where: { instanceId: data.instanceId, hash: { not: null } },
    orderBy: { seq: "desc" },
  });
  const seq = (last?.seq ?? 0) + 1;
  const actedAt = new Date();
  const comment = data.comment?.trim() ? data.comment.trim() : null;
  const base = {
    seq,
    instanceId: data.instanceId,
    stageOrder: data.stageOrder,
    action: data.action,
    actedById: data.actedById,
    comment,
    actedAt,
    onBehalfOfId: data.onBehalfOfId ?? null,
  };
  const prevHash = last?.hash ?? null;
  return tx.workflowStageAction.create({
    data: { ...base, hash: hashAction(base, prevHash), prevHash },
  });
}

/** Convenience for callers that are not already in a transaction. */
export function appendActionStandalone(data: NewAction) {
  return prisma.$transaction((tx) => appendAction(tx, data));
}

export async function verifyInstance(instanceId: string) {
  const rows = await prisma.workflowStageAction.findMany({
    where: { instanceId },
    orderBy: [{ seq: "asc" }, { actedAt: "asc" }],
  });
  const report = verifyChain(rows.map(toHistoryRow));
  return { instanceId, ...report, checkedAt: new Date().toISOString() };
}

const toHistoryRow = (r: {
  id: string;
  seq: number;
  instanceId: string;
  stageOrder: number;
  action: string;
  actedById: string;
  comment: string | null;
  actedAt: Date;
  onBehalfOfId: string | null;
  hash: string | null;
  prevHash: string | null;
}): HistoryRow => r;

/** Readable history for the case view. */
export async function historyFor(instanceId: string) {
  const rows = await prisma.workflowStageAction.findMany({
    where: { instanceId },
    orderBy: [{ actedAt: "asc" }, { seq: "asc" }],
  });
  const names = await nameMap(rows.flatMap((r) => [r.actedById, r.onBehalfOfId]));
  return rows.map((r) => ({
    id: r.id,
    seq: r.seq,
    stageOrder: r.stageOrder,
    action: r.action,
    comment: r.comment,
    actedAt: r.actedAt.toISOString(),
    actedByName: names.get(r.actedById) ?? "Unknown user",
    onBehalfOfName: r.onBehalfOfId ? (names.get(r.onBehalfOfId) ?? "Unknown user") : null,
    sealed: !!r.hash,
  }));
}

/** Admin audit: verify the most recent instances and list the ones whose chain is broken. */
export async function verifyRecent(actor: Actor, limit = 100) {
  if (!isWfAdmin(actor.role) && !["AUDITOR", "QA_OFFICER"].includes(actor.role))
    fail(403, "Only administrators and auditors can audit workflow history.");
  const instances = await prisma.workflowInstance.findMany({
    orderBy: { startedAt: "desc" },
    take: Math.min(Math.max(limit, 1), 300),
    select: { id: true, title: true },
  });
  const broken: { instanceId: string; title: string; reason: string }[] = [];
  let legacy = 0;
  for (const inst of instances) {
    const rep = await verifyInstance(inst.id);
    legacy += rep.legacy;
    if (!rep.ok)
      broken.push({
        instanceId: inst.id,
        title: inst.title,
        reason: rep.reason ?? "Chain broken.",
      });
  }
  return { checked: instances.length, broken, legacyRows: legacy };
}
