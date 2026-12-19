// B2 shared pure statistics helpers used by the workflow, admissions, HR and governance analytics services.
export const HOUR = 3_600_000;
export const DAY_MS = 86_400_000;

export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
export const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);
export const round = (n: number, dp = 1) => {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
};

/** Linear-interpolated percentile (p in 0..100). Empty input gives 0. */
export function percentile(xs: number[], p: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  if (s.length === 1) return s[0];
  const rank = (Math.min(100, Math.max(0, p)) / 100) * (s.length - 1);
  const lo = Math.floor(rank),
    hi = Math.ceil(rank);
  return s[lo] + (s[hi] - s[lo]) * (rank - lo);
}
export const median = (xs: number[]) => percentile(xs, 50);

/** Whole-number percentage, 0 when the denominator is 0. */
export const pct = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 100) : 0;

export function countBy<T>(rows: T[], key: (r: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    const k = key(r);
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

export function groupBy<T>(rows: T[], key: (r: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    const a = m.get(k);
    if (a) a.push(r);
    else m.set(k, [r]);
  }
  return m;
}

export const hoursBetween = (a: Date, b: Date) => (b.getTime() - a.getTime()) / HOUR;
export const daysBetween = (a: Date, b: Date) => (b.getTime() - a.getTime()) / DAY_MS;

/** Bradford factor: S^2 x D, where S is the number of separate absence spells and D the total days. A common HR early-warning score. */
export const bradford = (spells: number, totalDays: number) => spells * spells * totalDays;

export type BradfordBand = "none" | "watch" | "talk" | "warning";
export const bradfordBand = (score: number): BradfordBand =>
  score >= 400 ? "warning" : score >= 125 ? "talk" : score >= 50 ? "watch" : "none";
