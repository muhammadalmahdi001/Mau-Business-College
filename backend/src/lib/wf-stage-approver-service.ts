// B2 WFL-002 — named approvers per workflow stage.
import { prisma } from "./prisma.js";
import { audit, fail, isWfAdmin, nameMap, type Actor } from "./wf-common.js";

export async function listStageApprovers(stageId: string) {
  const rows = await prisma.wfStageApprover.findMany({
    where: { stageId },
    orderBy: { createdAt: "asc" },
  });
  const names = await nameMap(rows.map((r) => r.userId));
  return rows.map((r) => ({
    userId: r.userId,
    name: names.get(r.userId) ?? "Unknown user",
    addedAt: r.createdAt.toISOString(),
  }));
}

/** Replaces the named approvers of a stage. An empty list returns the stage to plain role-based approval. */
export async function setStageApprovers(actor: Actor, stageId: string, userIds: string[]) {
  if (!isWfAdmin(actor.role))
    fail(403, "Only the Principal, Deputy Principal or Super Admin can name approvers.");
  const stage = await prisma.workflowStage.findUnique({ where: { id: stageId } });
  if (!stage) fail(404, "Stage not found.");
  const unique = [...new Set(userIds)];
  if (unique.length) {
    const users = await prisma.user.findMany({
      where: { id: { in: unique }, isActive: true },
      select: { id: true },
    });
    const known = new Set(users.map((u) => u.id));
    const missing = unique.filter((u) => !known.has(u));
    if (missing.length) fail(400, "One of the chosen approvers has no active account.");
  }
  await prisma.$transaction([
    prisma.wfStageApprover.deleteMany({ where: { stageId } }),
    ...(unique.length
      ? [
          prisma.wfStageApprover.createMany({
            data: unique.map((userId) => ({ stageId, userId, addedById: actor.id })),
          }),
        ]
      : []),
  ]);
  await audit(actor, "STAGE_APPROVERS_SET", stageId, { userIds: unique });
  return listStageApprovers(stageId);
}

/** Stages the user is personally named on, with the live requests waiting there. */
export async function stagesNamingUser(userId: string) {
  const rows = await prisma.wfStageApprover.findMany({ where: { userId } });
  if (!rows.length) return [];
  const stages = await prisma.workflowStage.findMany({
    where: { id: { in: rows.map((r) => r.stageId) } },
    include: { definition: { select: { id: true, name: true, version: true } } },
  });
  return stages.map((s) => ({
    stageId: s.id,
    stageName: s.name,
    order: s.order,
    definitionId: s.definition.id,
    definitionName: s.definition.name,
    version: s.definition.version,
  }));
}
