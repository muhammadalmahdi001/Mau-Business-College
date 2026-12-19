// B2 WFL-004 / DIR-026 — amount thresholds on workflow stages. Pure: no database access.
import { enabledStages, type WorkflowSettings } from "./workflow-config-rules.js";

export type ThresholdStage = {
  order: number;
  name: string;
  approverRole: string;
  minAmount?: number | null;
  maxAmount?: number | null;
};

/** A stage with no band applies at every amount. When the instance has no amount we cannot judge, so every stage applies. */
export function stageApplies(stage: ThresholdStage, amount: number | null | undefined): boolean {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return true;
  if (stage.minAmount !== null && stage.minAmount !== undefined && amount < stage.minAmount)
    return false;
  if (stage.maxAmount !== null && stage.maxAmount !== undefined && amount > stage.maxAmount)
    return false;
  return true;
}

export function applicableStages<T extends ThresholdStage>(
  stages: T[],
  settings: WorkflowSettings,
  amount: number | null | undefined,
): T[] {
  return enabledStages(stages, settings).filter((s) => stageApplies(s, amount));
}

export function firstApplicableOrder<T extends ThresholdStage>(
  stages: T[],
  settings: WorkflowSettings,
  amount: number | null | undefined,
): number | null {
  return applicableStages(stages, settings, amount)[0]?.order ?? null;
}

/** Order of the next stage after `current` that applies, or null when `current` was the last one. */
export function nextApplicableOrder<T extends ThresholdStage>(
  stages: T[],
  settings: WorkflowSettings,
  amount: number | null | undefined,
  current: number,
): number | null {
  return applicableStages(stages, settings, amount).find((s) => s.order > current)?.order ?? null;
}

export type BandIssue = { severity: "error" | "warning"; stageOrder?: number; message: string };

/**
 * Checks the configured bands of a definition:
 *  - a band must not be negative or reversed (min > max),
 *  - every amount from 0 upward must be covered by at least one stage (no gap where nobody would approve),
 *  - two stages for the same approver role must not cover the same amounts (the second would be redundant).
 */
export function validateBands(stages: ThresholdStage[]): BandIssue[] {
  const issues: BandIssue[] = [];
  for (const s of stages) {
    if (s.minAmount !== null && s.minAmount !== undefined && s.minAmount < 0)
      issues.push({
        severity: "error",
        stageOrder: s.order,
        message: `"${s.name}": the lowest amount cannot be negative.`,
      });
    if (s.maxAmount !== null && s.maxAmount !== undefined && s.maxAmount < 0)
      issues.push({
        severity: "error",
        stageOrder: s.order,
        message: `"${s.name}": the highest amount cannot be negative.`,
      });
    if (
      s.minAmount !== null &&
      s.minAmount !== undefined &&
      s.maxAmount !== null &&
      s.maxAmount !== undefined &&
      s.minAmount > s.maxAmount
    ) {
      issues.push({
        severity: "error",
        stageOrder: s.order,
        message: `"${s.name}": the lowest amount is higher than the highest amount.`,
      });
    }
  }
  if (issues.some((i) => i.severity === "error")) return issues;

  // Coverage: test one amount inside every interval between the band edges, and one beyond the last edge.
  const edges = new Set<number>([0]);
  for (const s of stages) {
    if (s.minAmount !== null && s.minAmount !== undefined) edges.add(s.minAmount);
    if (s.maxAmount !== null && s.maxAmount !== undefined) edges.add(s.maxAmount);
  }
  const sorted = [...edges].sort((a, b) => a - b);
  const probes: number[] = [];
  sorted.forEach((e, i) => {
    probes.push(e);
    const next = sorted[i + 1];
    probes.push(next === undefined ? e + 1 : (e + next) / 2);
  });
  for (const amount of probes) {
    if (!stages.some((s) => stageApplies(s, amount))) {
      issues.push({
        severity: "error",
        message: `No stage approves an amount of ${formatAmount(amount)}. Close the gap so every amount has an approver.`,
      });
      break;
    }
  }
  const byRole = new Map<string, ThresholdStage[]>();
  for (const s of stages) byRole.set(s.approverRole, [...(byRole.get(s.approverRole) ?? []), s]);
  for (const [role, list] of byRole) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        if (rangesOverlap(list[i], list[j])) {
          issues.push({
            severity: "warning",
            stageOrder: list[j].order,
            message: `"${list[i].name}" and "${list[j].name}" both use ${role} for overlapping amounts.`,
          });
        }
      }
    }
  }
  return issues;
}

function rangesOverlap(a: ThresholdStage, b: ThresholdStage): boolean {
  const aMin = a.minAmount ?? 0;
  const bMin = b.minAmount ?? 0;
  const aMax = a.maxAmount ?? Number.POSITIVE_INFINITY;
  const bMax = b.maxAmount ?? Number.POSITIVE_INFINITY;
  return aMin <= bMax && bMin <= aMax;
}

export function formatAmount(n: number): string {
  return n.toLocaleString("en-KE", { maximumFractionDigits: 2 });
}

/** Human description of one stage's band for previews. */
export function describeBand(s: ThresholdStage): string {
  const lo = s.minAmount ?? null;
  const hi = s.maxAmount ?? null;
  if (lo === null && hi === null) return "any amount";
  if (lo !== null && hi === null) return `${formatAmount(lo)} and above`;
  if (lo === null && hi !== null) return `up to ${formatAmount(hi)}`;
  return `${formatAmount(lo as number)} to ${formatAmount(hi as number)}`;
}
