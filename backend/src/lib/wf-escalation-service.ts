// B2 WFL-009 — escalate approvals that sit too long to a more senior role.
import { prisma } from "./prisma.js";
import { escalationLevelDue } from "./wf-deadline-rules.js";
import { fail, instanceInclude, isWfAdmin, nameMap, notifyUsers, type Actor } from "./wf-common.js";

/** Roles that may decide a stage because it has been escalated (used by the act service). */
export async function escalatedRolesFor(instanceId: string, stageOrder: number): Promise<string[]> {
  const rows = await prisma.wfEscalation.findMany({
    where: { instanceId, stageOrder },
    select: { toRole: true },
  });
  return [...new Set(rows.map((r) => r.toRole))];
}

/** Escalates every in-progress instance that has reached a new level. Returns how many escalations were recorded. */
export async function escalateOverdue(now: Date): Promise<number> {
  const open = await prisma.workflowInstance.findMany({
    where: { status: "in_progress", stageEnteredAt: { not: null } },
    include: instanceInclude,
    take: 1000,
  });
  let count = 0;
  for (const inst of open) {
    const stage = inst.definition.stages.find((s) => s.order === inst.currentStageOrder);
    if (!stage || !stage.escalateToRole || !stage.escalateAfterHours || !inst.stageEnteredAt)
      continue;
    const level = escalationLevelDue(
      inst.stageEnteredAt,
      stage.escalateAfterHours,
      now,
      inst.escalationLevel,
    );
    if (level === null) continue;
    const exists = await prisma.wfEscalation.findUnique({
      where: {
        instanceId_stageOrder_level: { instanceId: inst.id, stageOrder: stage.order, level },
      },
    });
    if (exists) continue;
    const people = await prisma.user.findMany({
      where: { role: stage.escalateToRole, isActive: true },
      select: { id: true },
      take: 100,
    });
    const notified = await notifyUsers(
      people.map((p) => p.id),
      "Escalated approval",
      `"${inst.title}" has waited ${stage.escalateAfterHours * level} hours at "${stage.name}" and is escalated to you.`,
    );
    await prisma.$transaction([
      prisma.wfEscalation.create({
        data: {
          instanceId: inst.id,
          stageOrder: stage.order,
          level,
          fromRole: stage.approverRole as string,
          toRole: stage.escalateToRole as string,
          reason: `No decision after ${stage.escalateAfterHours * level} hours`,
          notified,
        },
      }),
      prisma.workflowInstance.update({
        where: { id: inst.id },
        data: { escalationLevel: level, escalatedAt: now },
      }),
    ]);
    count += 1;
  }
  return count;
}

export async function escalationsFor(instanceId: string) {
  const rows = await prisma.wfEscalation.findMany({
    where: { instanceId },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((r) => ({
    id: r.id,
    stageOrder: r.stageOrder,
    level: r.level,
    fromRole: r.fromRole,
    toRole: r.toRole,
    reason: r.reason,
    notified: r.notified,
    at: r.createdAt.toISOString(),
  }));
}

export async function recentEscalations(actor: Actor) {
  if (!isWfAdmin(actor.role) && !["AUDITOR", "QA_OFFICER"].includes(actor.role))
    fail(403, "Only administrators and auditors can see escalations.");
  const rows = await prisma.wfEscalation.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
  const instances = await prisma.workflowInstance.findMany({
    where: { id: { in: rows.map((r) => r.instanceId) } },
    select: { id: true, title: true, status: true, startedById: true },
  });
  const byId = new Map(instances.map((i) => [i.id, i]));
  const names = await nameMap(instances.map((i) => i.startedById));
  return rows.map((r) => {
    const i = byId.get(r.instanceId);
    return {
      id: r.id,
      instanceId: r.instanceId,
      title: i?.title ?? "Removed request",
      status: i?.status ?? "unknown",
      startedByName: i ? (names.get(i.startedById) ?? "Unknown user") : "",
      stageOrder: r.stageOrder,
      level: r.level,
      fromRole: r.fromRole,
      toRole: r.toRole,
      reason: r.reason,
      notified: r.notified,
      at: r.createdAt.toISOString(),
    };
  });
}
