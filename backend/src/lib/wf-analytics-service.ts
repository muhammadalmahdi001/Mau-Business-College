// B2 WFL-008/009 — workflow performance report: how long each approval type takes, where it stalls and who carries the load.
import { prisma } from "./prisma.js";
import { bottleneck, stageDwell, summariseDefinition, workload } from "./wf-analytics-rules.js";
import { DAY_MS } from "./b2-stats-rules.js";

export async function performance(windowDays = 90, now = new Date()) {
  const since = new Date(now.getTime() - Math.min(Math.max(windowDays, 7), 730) * DAY_MS);
  const instances = await prisma.workflowInstance.findMany({
    where: { startedAt: { gte: since } },
    select: {
      id: true,
      definitionId: true,
      status: true,
      startedAt: true,
      completedAt: true,
      dueAt: true,
      overdueAt: true,
      resubmitCount: true,
      escalationLevel: true,
    },
    take: 5000,
  });
  const defs = await prisma.workflowDefinition.findMany({
    where: { id: { in: [...new Set(instances.map((i) => i.definitionId))] } },
    select: {
      id: true,
      name: true,
      version: true,
      stages: { select: { order: true, name: true } },
    },
  });
  const actions = await prisma.workflowStageAction.findMany({
    where: { instanceId: { in: instances.map((i) => i.id) } },
    select: { instanceId: true, stageOrder: true, action: true, actedAt: true, actedById: true },
    take: 20000,
  });
  const names = new Map(
    (
      await prisma.user.findMany({
        where: { id: { in: [...new Set(actions.map((a) => a.actedById))] } },
        select: { id: true, email: true },
      })
    ).map((u) => [u.id, u.email]),
  );

  const rows = defs
    .map((d) => {
      const mine = instances.filter((i) => i.definitionId === d.id);
      const acts = actions.filter((a) => mine.some((i) => i.id === a.instanceId));
      const dwell = stageDwell(mine, acts);
      const slow = bottleneck(dwell);
      return {
        name: d.name,
        version: d.version,
        ...summariseDefinition(d.id, mine, now),
        stages: dwell.map((s) => ({
          ...s,
          name: d.stages.find((x) => x.order === s.stageOrder)?.name ?? `Stage ${s.stageOrder}`,
        })),
        bottleneck: slow
          ? {
              stageOrder: slow.stageOrder,
              name:
                d.stages.find((x) => x.order === slow.stageOrder)?.name ??
                `Stage ${slow.stageOrder}`,
              medianHours: slow.medianHours,
            }
          : null,
      };
    })
    .sort((a, b) => b.total - a.total);

  return {
    windowDays,
    since,
    instances: instances.length,
    definitions: rows,
    approvers: workload(actions)
      .slice(0, 15)
      .map((w) => ({ ...w, who: names.get(w.userId) ?? w.userId })),
  };
}
