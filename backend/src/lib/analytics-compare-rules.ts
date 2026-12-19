// A31 ANA018/019/029-033/035/045 — cohort and course comparison with filters, thresholds and privacy-safe grouping. Pure rules.
export type Thresholds = {
  minGroupSize: number;
  lowAttendancePercent: number;
  atRiskScorePercent: number;
  lowCompletionPercent: number;
};
export const DEFAULT_THRESHOLDS: Thresholds = {
  minGroupSize: 5,
  lowAttendancePercent: 75,
  atRiskScorePercent: 50,
  lowCompletionPercent: 60,
};

export function checkThresholds(t: Partial<Thresholds>): string | null {
  const pct = (k: keyof Thresholds, label: string) =>
    t[k] !== undefined && (!Number.isFinite(t[k]) || (t[k] as number) < 0 || (t[k] as number) > 100)
      ? `${label} must be between 0 and 100.`
      : null;
  if (
    t.minGroupSize !== undefined &&
    (!Number.isInteger(t.minGroupSize) || t.minGroupSize < 3 || t.minGroupSize > 50)
  )
    return "The smallest group shown must be a whole number from 3 to 50, so individuals cannot be picked out.";
  return (
    pct("lowAttendancePercent", "The low-attendance line") ??
    pct("atRiskScorePercent", "The at-risk score line") ??
    pct("lowCompletionPercent", "The low-completion line")
  );
}
export const mergeThresholds = (stored: unknown): Thresholds => ({
  ...DEFAULT_THRESHOLDS,
  ...(typeof stored === "object" && stored ? (stored as Partial<Thresholds>) : {}),
});

export type Filters = {
  from?: Date | null;
  to?: Date | null;
  programmeId?: string | null;
  unitId?: string | null;
  intake?: string | null;
};
export function parseFilters(
  q: Record<string, unknown>,
  now = new Date(),
): { filters: Filters; problem: string | null } {
  const s = (k: string) =>
    typeof q[k] === "string" && (q[k] as string).trim()
      ? (q[k] as string).trim().slice(0, 80)
      : null;
  const d = (k: string) => {
    const v = s(k);
    if (!v) return null;
    const x = new Date(v);
    return isNaN(x.getTime()) ? undefined : x;
  };
  const from = d("from"),
    to = d("to");
  if (from === undefined || to === undefined)
    return { filters: {}, problem: "Dates are not valid." };
  if (from && to && to.getTime() < from.getTime())
    return { filters: {}, problem: "The end date is before the start date." };
  if (to && to.getTime() > now.getTime() + 86_400_000)
    return { filters: {}, problem: "The end date is in the future." };
  if (from && to && to.getTime() - from.getTime() > 5 * 366 * 86_400_000)
    return { filters: {}, problem: "Choose a period of five years or less." };
  return {
    filters: { from, to, programmeId: s("programmeId"), unitId: s("unitId"), intake: s("intake") },
    problem: null,
  };
}
export const filterSummary = (f: Filters) => ({
  from: f.from?.toISOString() ?? null,
  to: f.to?.toISOString() ?? null,
  programmeId: f.programmeId ?? null,
  unitId: f.unitId ?? null,
  intake: f.intake ?? null,
});

export type Row = {
  group: string;
  groupLabel: string;
  studentId: string;
  status: string;
  attendancePresent: number;
  attendanceTotal: number;
  scorePercent: number | null;
};
export type Metrics = {
  students: number;
  completed: number;
  failed: number;
  withdrawn: number;
  inProgress: number;
  completionRate: number | null;
  avgScorePercent: number | null;
  attendancePercent: number | null;
};
export type Group = {
  key: string;
  label: string;
  suppressed: boolean;
  metrics: Metrics | null;
  flags: string[];
  n: number;
};

const r1 = (n: number) => Math.round(n * 10) / 10;
export function metricsOf(rows: Row[]): Metrics {
  const ids = new Set(rows.map((r) => r.studentId));
  const c = (s: string) => rows.filter((r) => r.status === s).length;
  const decided = c("completed") + c("failed") + c("withdrawn");
  const scores = rows.map((r) => r.scorePercent).filter((x): x is number => x !== null);
  const pres = rows.reduce((a, r) => a + r.attendancePresent, 0),
    tot = rows.reduce((a, r) => a + r.attendanceTotal, 0);
  return {
    students: ids.size,
    completed: c("completed"),
    failed: c("failed"),
    withdrawn: c("withdrawn"),
    inProgress: c("in_progress"),
    completionRate: decided ? r1((c("completed") / decided) * 100) : null,
    avgScorePercent: scores.length ? r1(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
    attendancePercent: tot ? r1((pres / tot) * 100) : null,
  };
}
export function flagsFor(m: Metrics, t: Thresholds): string[] {
  const out: string[] = [];
  if (m.attendancePercent !== null && m.attendancePercent < t.lowAttendancePercent)
    out.push("low_attendance");
  if (m.avgScorePercent !== null && m.avgScorePercent < t.atRiskScorePercent)
    out.push("at_risk_scores");
  if (m.completionRate !== null && m.completionRate < t.lowCompletionPercent)
    out.push("low_completion");
  return out;
}
/**
 * ANA035 — a group smaller than the threshold is never shown on its own. Small groups are pooled into one
 * "Other (small groups)" row only when the pool itself reaches the threshold; otherwise they are dropped from the output.
 */
export function compareGroups(
  rows: Row[],
  t: Thresholds,
): { groups: Group[]; hiddenGroups: number } {
  const by = new Map<string, { label: string; rows: Row[] }>();
  for (const r of rows) {
    const e = by.get(r.group) ?? { label: r.groupLabel, rows: [] };
    e.rows.push(r);
    by.set(r.group, e);
  }
  const shown: Group[] = [],
    small: Row[] = [];
  let smallGroups = 0;
  for (const [key, e] of by) {
    const n = new Set(e.rows.map((r) => r.studentId)).size;
    if (n >= t.minGroupSize) {
      const m = metricsOf(e.rows);
      shown.push({ key, label: e.label, suppressed: false, metrics: m, flags: flagsFor(m, t), n });
    } else {
      small.push(...e.rows);
      smallGroups++;
    }
  }
  shown.sort(
    (a, b) =>
      (b.metrics!.completionRate ?? -1) - (a.metrics!.completionRate ?? -1) ||
      a.label.localeCompare(b.label),
  );
  const pooledN = new Set(small.map((r) => r.studentId)).size;
  if (smallGroups >= 2 && pooledN >= t.minGroupSize) {
    const m = metricsOf(small);
    shown.push({
      key: "__other",
      label: "Other (small groups)",
      suppressed: false,
      metrics: m,
      flags: flagsFor(m, t),
      n: pooledN,
    });
    return { groups: shown, hiddenGroups: 0 };
  }
  return { groups: shown, hiddenGroups: smallGroups };
}
/** Difference of the best and worst shown group, so a reader sees the spread at a glance. */
export function spread(groups: Group[]) {
  const pick = (f: (m: Metrics) => number | null) => {
    const v = groups
      .filter((g) => g.metrics && f(g.metrics) !== null)
      .map((g) => ({ label: g.label, v: f(g.metrics!) as number }))
      .sort((a, b) => b.v - a.v);
    return v.length >= 2
      ? { best: v[0], worst: v[v.length - 1], gap: r1(v[0].v - v[v.length - 1].v) }
      : null;
  };
  return {
    completion: pick((m) => m.completionRate),
    score: pick((m) => m.avgScorePercent),
    attendance: pick((m) => m.attendancePercent),
  };
}
export const VIEWS = ["cohorts", "courses"] as const;
export const accessLogEntry = (view: string, f: Filters, groupsShown: number) => ({
  view: (VIEWS as readonly string[]).includes(view) ? view : "other",
  filters: filterSummary(f),
  groupsShown,
});
