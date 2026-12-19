// B3 DIR-018 — institutional policies run through the shared approval workflow, then publish, review and retire.
import { prisma } from "./prisma.js";
import {
  addMonths,
  draftProblem,
  isEditable,
  moveProblem,
  reviewState,
  STATUS_TEXT,
  type PolicyDraft,
} from "./wf-policy-rules.js";
import { audit, fail, nameMap, notifyUsers, type Actor } from "./wf-common.js";
import { startInstance } from "./wf-act-service.js";

const event = (policyId: string, action: string, actorId: string, note?: string) =>
  prisma.wfPolicyEvent.create({ data: { policyId, action, actorId, note: note?.trim() || null } });

export async function createPolicy(actor: Actor, d: PolicyDraft) {
  const bad = draftProblem(d);
  if (bad) fail(400, bad);
  const dup = await prisma.wfPolicy.findFirst({
    where: {
      title: { equals: d.title.trim(), mode: "insensitive" },
      status: { notIn: ["retired"] },
    },
    select: { id: true },
  });
  if (dup)
    fail(409, "A policy with this title already exists. Open it instead of creating a second one.");
  const row = await prisma.wfPolicy.create({
    data: {
      title: d.title.trim(),
      category: d.category,
      summary: d.summary.trim(),
      documentUrl: d.documentUrl.trim(),
      reviewEveryMonths: d.reviewEveryMonths,
      ownerId: actor.id,
    },
  });
  await event(row.id, "created", actor.id);
  await audit(actor, "POLICY_CREATED", row.id, { title: row.title });
  return row;
}

export async function editPolicy(actor: Actor, id: string, d: PolicyDraft) {
  const row = await prisma.wfPolicy.findUnique({ where: { id } });
  if (!row) fail(404, "Policy not found.");
  if (!isEditable(row.status)) fail(409, "Only a draft or a returned policy can be edited.");
  if (row.ownerId !== actor.id && actor.role !== "PRINCIPAL" && actor.role !== "SUPER_ADMIN")
    fail(403, "Only the policy owner or the Principal can edit it.");
  const bad = draftProblem(d);
  if (bad) fail(400, bad);
  const out = await prisma.wfPolicy.update({
    where: { id },
    data: {
      title: d.title.trim(),
      category: d.category,
      summary: d.summary.trim(),
      documentUrl: d.documentUrl.trim(),
      reviewEveryMonths: d.reviewEveryMonths,
      version: row.status === "rejected" ? { increment: 1 } : undefined,
      status: "draft",
    },
  });
  await event(id, "edited", actor.id);
  return out;
}

export async function submitPolicy(actor: Actor, id: string, definitionId: string) {
  const row = await prisma.wfPolicy.findUnique({ where: { id } });
  if (!row) fail(404, "Policy not found.");
  if (row.status !== "draft") fail(409, "Only a draft can be sent for approval.");
  if (row.ownerId !== actor.id && actor.role !== "PRINCIPAL" && actor.role !== "SUPER_ADMIN")
    fail(403, "Only the policy owner can send it for approval.");
  const started = await startInstance(actor, {
    definitionId,
    title: `Policy approval: ${row.title} (v${row.version})`,
    entityType: "policy",
    entityId: row.id,
  });
  const instanceId =
    (started as { id?: string; instanceId?: string }).id ??
    (started as { instanceId?: string }).instanceId;
  if (!instanceId) fail(500, "The approval request could not be started.");
  const out = await prisma.wfPolicy.update({
    where: { id },
    data: { status: "in_review", workflowInstanceId: instanceId, submittedAt: new Date() },
  });
  await event(id, "submitted", actor.id);
  await audit(actor, "POLICY_SUBMITTED", id, { instanceId });
  return out;
}

/** Called from the engine when the policy's request reaches a final decision. */
export async function syncPolicyOutcome(instanceId: string, status: string) {
  const policy = await prisma.wfPolicy.findFirst({
    where: { workflowInstanceId: instanceId, status: "in_review" },
  });
  if (!policy || (status !== "approved" && status !== "rejected")) return null;
  const out = await prisma.wfPolicy.update({
    where: { id: policy.id },
    data:
      status === "approved"
        ? { status: "approved", approvedAt: new Date() }
        : { status: "rejected" },
  });
  await event(policy.id, status, policy.ownerId, `Decided through the approval workflow.`);
  await notifyUsers(
    [policy.ownerId],
    `Policy ${status}`,
    `"${policy.title}" was ${status === "approved" ? "approved. You can now publish it" : "returned. Open it to see why and revise it"}.`,
  );
  return out;
}

export async function publishPolicy(actor: Actor, id: string) {
  const row = await prisma.wfPolicy.findUnique({ where: { id } });
  if (!row) fail(404, "Policy not found.");
  const bad = moveProblem(row.status, "published", "");
  if (bad) fail(409, bad);
  const now = new Date();
  const out = await prisma.$transaction(async (tx) => {
    const updated = await tx.wfPolicy.update({
      where: { id },
      data: {
        status: "published",
        publishedAt: now,
        publishedById: actor.id,
        nextReviewAt: addMonths(now, row.reviewEveryMonths),
      },
    });
    await tx.wfPolicyEvent.create({
      data: { policyId: id, action: "published", actorId: actor.id },
    });
    return updated;
  });
  await audit(actor, "POLICY_PUBLISHED", id, { version: row.version });
  return out;
}

export async function retirePolicy(actor: Actor, id: string, reason: string) {
  const row = await prisma.wfPolicy.findUnique({ where: { id } });
  if (!row) fail(404, "Policy not found.");
  const bad = moveProblem(row.status, "retired", reason);
  if (bad) fail(409, bad);
  const out = await prisma.wfPolicy.update({
    where: { id },
    data: {
      status: "retired",
      retiredAt: new Date(),
      retireReason: reason.trim(),
      nextReviewAt: null,
    },
  });
  await event(id, "retired", actor.id, reason);
  await audit(actor, "POLICY_RETIRED", id, {});
  return out;
}

export async function reopenForReview(actor: Actor, id: string, definitionId: string) {
  const row = await prisma.wfPolicy.findUnique({ where: { id } });
  if (!row) fail(404, "Policy not found.");
  if (row.status !== "published") fail(409, "Only a policy in force can be reopened for review.");
  await prisma.wfPolicy.update({
    where: { id },
    data: { status: "draft", version: { increment: 1 } },
  });
  await event(id, "reopened", actor.id);
  return submitPolicy({ id: row.ownerId, role: actor.role }, id, definitionId).catch(async (e) => {
    await prisma.wfPolicy.update({
      where: { id },
      data: { status: "published", version: row.version },
    });
    throw e;
  });
}

export async function listPolicies(f: { status?: string; category?: string; q?: string }) {
  const rows = await prisma.wfPolicy.findMany({
    where: {
      ...(f.status ? { status: f.status } : {}),
      ...(f.category ? { category: f.category } : {}),
      ...(f.q ? { title: { contains: f.q, mode: "insensitive" as const } } : {}),
    },
    orderBy: [{ updatedAt: "desc" }],
    take: 200,
  });
  const names = await nameMap(rows.map((r) => r.ownerId));
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    category: r.category,
    status: r.status,
    statusText: STATUS_TEXT[r.status] ?? r.status,
    version: r.version,
    owner: names.get(r.ownerId) ?? "Unknown user",
    review: reviewState(r.nextReviewAt, r.status),
    nextReviewAt: r.nextReviewAt?.toISOString() ?? null,
    workflowInstanceId: r.workflowInstanceId,
    updatedAt: r.updatedAt.toISOString(),
  }));
}

export async function policyDetail(id: string) {
  const r = await prisma.wfPolicy.findUnique({ where: { id } });
  if (!r) fail(404, "Policy not found.");
  const events = await prisma.wfPolicyEvent.findMany({
    where: { policyId: id },
    orderBy: { createdAt: "asc" },
  });
  const names = await nameMap([r.ownerId, r.publishedById, ...events.map((e) => e.actorId)]);
  const inst = r.workflowInstanceId
    ? await prisma.workflowInstance.findUnique({
        where: { id: r.workflowInstanceId },
        select: { status: true, currentStageOrder: true, title: true },
      })
    : null;
  return {
    id: r.id,
    title: r.title,
    category: r.category,
    summary: r.summary,
    documentUrl: r.documentUrl,
    status: r.status,
    statusText: STATUS_TEXT[r.status] ?? r.status,
    version: r.version,
    reviewEveryMonths: r.reviewEveryMonths,
    nextReviewAt: r.nextReviewAt?.toISOString() ?? null,
    review: reviewState(r.nextReviewAt, r.status),
    owner: names.get(r.ownerId) ?? "Unknown user",
    ownerId: r.ownerId,
    publishedBy: r.publishedById ? (names.get(r.publishedById) ?? "") : "",
    retireReason: r.retireReason,
    approval: inst ? { status: inst.status, stage: inst.currentStageOrder } : null,
    events: events.map((e) => ({
      id: e.id,
      action: e.action,
      note: e.note,
      by: names.get(e.actorId) ?? "Unknown user",
      at: e.createdAt.toISOString(),
    })),
  };
}

export async function approvalWorkflows() {
  const rows = await prisma.workflowDefinition.findMany({
    where: { isActive: true, supersededAt: null },
    select: { id: true, name: true, category: true },
    orderBy: { name: "asc" },
  });
  return rows;
}

export async function policySummary() {
  const g = await prisma.wfPolicy.groupBy({ by: ["status"], _count: { _all: true } });
  const n = (s: string) => g.find((x) => x.status === s)?._count._all ?? 0;
  const overdue = await prisma.wfPolicy.count({
    where: { status: "published", nextReviewAt: { lt: new Date() } },
  });
  return {
    draft: n("draft"),
    inReview: n("in_review"),
    approved: n("approved"),
    published: n("published"),
    retired: n("retired"),
    overdue,
  };
}
