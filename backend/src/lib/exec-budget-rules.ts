// B3 DIR-007 — budget utilisation: allocated against spent, by category, with warn / critical / under-spent flags. Pure.
import { pct } from "./exec-math.js";

export type Thresholds = { warnPercent: number; criticalPercent: number; underPercent: number };
export const DEFAULTS: Thresholds = { warnPercent: 80, criticalPercent: 100, underPercent: 30 };
export type Flag = "ok" | "warn" | "critical" | "under" | "no_budget";

/** "2026-S1" is January to June, "2026-S2" is July to December. Anything else is not understood. */
export function periodRange(period: string): { from: Date; to: Date } | null {
  const m = /^(\d{4})-S([12])$/.exec(period.trim());
  if (!m) return null;
  const y = Number(m[1]);
  return m[2] === "1"
    ? { from: new Date(Date.UTC(y, 0, 1)), to: new Date(Date.UTC(y, 6, 1)) }
    : { from: new Date(Date.UTC(y, 6, 1)), to: new Date(Date.UTC(y + 1, 0, 1)) };
}
export function elapsedShare(range: { from: Date; to: Date }, now: Date): number {
  const total = range.to.getTime() - range.from.getTime();
  return Math.max(0, Math.min(1, (now.getTime() - range.from.getTime()) / total));
}

export function flagFor(allocated: number, spent: number, t: Thresholds, elapsed: number): Flag {
  if (allocated <= 0) return spent > 0 ? "no_budget" : "ok";
  const used = pct(spent, allocated);
  if (used >= t.criticalPercent) return "critical";
  if (used >= t.warnPercent) return "warn";
  if (elapsed >= 0.7 && used < t.underPercent) return "under";
  return "ok";
}

export type CategoryLine = {
  category: string;
  allocated: number;
  spent: number;
  used: number;
  remaining: number;
  flag: Flag;
};
export function utilisation(
  budgets: { category: string; amount: number }[],
  spend: { category: string; amount: number }[],
  t: Thresholds,
  elapsed: number,
): CategoryLine[] {
  const cats = [
    ...new Set([...budgets.map((b) => b.category), ...spend.map((s) => s.category)]),
  ].sort();
  return cats.map((category) => {
    const allocated = budgets
      .filter((b) => b.category === category)
      .reduce((a, b) => a + b.amount, 0);
    const spent = spend.filter((s) => s.category === category).reduce((a, s) => a + s.amount, 0);
    return {
      category,
      allocated,
      spent,
      used: pct(spent, allocated),
      remaining: allocated - spent,
      flag: flagFor(allocated, spent, t, elapsed),
    };
  });
}

export function thresholdProblem(t: Thresholds): string | null {
  const ints = [t.warnPercent, t.criticalPercent, t.underPercent];
  if (!ints.every(Number.isInteger)) return "Use whole numbers.";
  if (t.warnPercent < 1 || t.criticalPercent > 200)
    return "Levels must be between 1 and 200 percent.";
  if (t.warnPercent >= t.criticalPercent)
    return "The warning level must be below the critical level.";
  if (t.underPercent < 0 || t.underPercent >= t.warnPercent)
    return "The under-spend level must be below the warning level.";
  return null;
}
