// A31 EXTN016 — per-institution workflow configuration: pure rules.
export type WorkflowSettings = { disabledStageOrders: number[] };
export type StageLite = { order: number; name?: string };

export function parseSettings(raw: unknown): WorkflowSettings {
  const d = (raw as { disabledStageOrders?: unknown } | null)?.disabledStageOrders;
  return {
    disabledStageOrders: Array.isArray(d)
      ? [...new Set(d.filter((n): n is number => Number.isInteger(n)))].sort((a, b) => a - b)
      : [],
  };
}

export function checkSettings(stages: StageLite[], next: WorkflowSettings): string | null {
  const orders = new Set(stages.map((s) => s.order));
  for (const o of next.disabledStageOrders)
    if (!orders.has(o)) return `Stage ${o} does not exist in this workflow.`;
  if (stages.length > 0 && next.disabledStageOrders.length >= stages.length)
    return "At least one stage must stay enabled.";
  return null;
}

export const enabledStages = <T extends StageLite>(stages: T[], s: WorkflowSettings): T[] =>
  stages.filter((x) => !s.disabledStageOrders.includes(x.order)).sort((a, b) => a.order - b.order);

export function firstOrder(stages: StageLite[], s: WorkflowSettings): number | null {
  return enabledStages(stages, s)[0]?.order ?? null;
}
/** The stage an approval moves to, or null when the approved stage was the last enabled one. */
export function nextOrder(
  stages: StageLite[],
  s: WorkflowSettings,
  current: number,
): number | null {
  return enabledStages(stages, s).find((x) => x.order > current)?.order ?? null;
}
/** In-flight instances sitting on a stage that is being disabled would be stranded; report them. */
export function strandedOnDisable(currentOrders: number[], next: WorkflowSettings): number {
  return currentOrders.filter((o) => next.disabledStageOrders.includes(o)).length;
}
