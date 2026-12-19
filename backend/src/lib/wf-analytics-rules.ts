// B2 WFL-008/009 — pure analytics over workflow instances and their stage actions: cycle time, SLA breach, bottleneck stage.
import { hoursBetween, median, percentile, pct, round, groupBy } from "./b2-stats-rules.js";

export type InstanceFact = {
  id: string;
  definitionId: string;
  status: string;
  startedAt: Date;
  completedAt: Date | null;
  dueAt: Date | null;
  overdueAt: Date | null;
  resubmitCount: number;
  escalationLevel: number;
};
export type ActionFact = { instanceId: string; stageOrder: number; action: string; actedAt: Date };

export type DefinitionSummary = {
  definitionId: string;
  total: number;
  open: number;
  approved: number;
  rejected: number;
  cancelled: number;
  medianHours: number;
  p90Hours: number;
  breachedPct: number;
  escalatedPct: number;
  resubmittedPct: number;
};

const CLOSED = new Set(["approved", "rejected", "cancelled", "reversed"]);

export function summariseDefinition(
  definitionId: string,
  rows: InstanceFact[],
  now: Date,
): DefinitionSummary {
  const done = rows.filter((r) => r.completedAt && CLOSED.has(r.status));
  const hours = done.map((r) => hoursBetween(r.startedAt, r.completedAt as Date));
  const breached = rows.filter(
    (r) => r.overdueAt || (r.dueAt && (r.completedAt ?? now) > r.dueAt),
  ).length;
  return {
    definitionId,
    total: rows.length,
    open: rows.filter((r) => r.status === "in_progress").length,
    approved: rows.filter((r) => r.status === "approved").length,
    rejected: rows.filter((r) => r.status === "rejected").length,
    cancelled: rows.filter((r) => r.status === "cancelled").length,
    medianHours: round(median(hours)),
    p90Hours: round(percentile(hours, 90)),
    breachedPct: pct(breached, rows.length),
    escalatedPct: pct(rows.filter((r) => r.escalationLevel > 0).length, rows.length),
    resubmittedPct: pct(rows.filter((r) => r.resubmitCount > 0).length, rows.length),
  };
}

export type StageDwell = {
  stageOrder: number;
  samples: number;
  medianHours: number;
  p90Hours: number;
};

/** Time each instance spent at each stage: the gap between the previous action (or the start) and the action that left the stage. */
export function stageDwell(instances: InstanceFact[], actions: ActionFact[]): StageDwell[] {
  const start = new Map(instances.map((i) => [i.id, i.startedAt]));
  const byInstance = groupBy(actions, (a) => a.instanceId);
  const perStage = new Map<number, number[]>();
  for (const [id, list] of byInstance) {
    const s = start.get(id);
    if (!s) continue;
    let prev = s;
    for (const a of [...list].sort((x, y) => x.actedAt.getTime() - y.actedAt.getTime())) {
      const h = Math.max(0, hoursBetween(prev, a.actedAt));
      const arr = perStage.get(a.stageOrder) ?? [];
      arr.push(h);
      perStage.set(a.stageOrder, arr);
      prev = a.actedAt;
    }
  }
  return [...perStage.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([stageOrder, hs]) => ({
      stageOrder,
      samples: hs.length,
      medianHours: round(median(hs)),
      p90Hours: round(percentile(hs, 90)),
    }));
}

/** The slowest stage by median dwell, ignoring stages with fewer than minSamples observations. */
export function bottleneck(d: StageDwell[], minSamples = 3): StageDwell | null {
  const ok = d.filter((x) => x.samples >= minSamples);
  if (!ok.length) return null;
  return ok.reduce((a, b) => (b.medianHours > a.medianHours ? b : a));
}

/** Approver workload: actions per user, so uneven loading is visible. */
export function workload(
  actions: { actedById: string }[],
): { userId: string; actions: number; sharePct: number }[] {
  const g = groupBy(actions, (a) => a.actedById);
  const total = actions.length;
  return [...g.entries()]
    .map(([userId, l]) => ({ userId, actions: l.length, sharePct: pct(l.length, total) }))
    .sort((a, b) => b.actions - a.actions);
}
