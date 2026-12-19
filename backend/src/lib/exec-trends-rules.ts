// B3 DIR-002 — intake trends: monthly series, year-on-year and progress against intake targets. Pure.
import { lastMonths, monthKey, pct } from "./exec-math.js";

export const METRICS = [
  { id: "applications", label: "Applications" },
  { id: "offers", label: "Offers issued" },
  { id: "acceptances", label: "Offers accepted" },
  { id: "enrolments", label: "Students enrolled" },
] as const;
export type Metric = (typeof METRICS)[number]["id"];
export const isMetric = (m: string): m is Metric => METRICS.some((x) => x.id === m);

export function monthlySeries(
  dates: Date[],
  months: number,
  now: Date,
): { month: string; count: number }[] {
  const keys = lastMonths(months, now);
  const counts = new Map<string, number>();
  for (const d of dates) counts.set(monthKey(d), (counts.get(monthKey(d)) ?? 0) + 1);
  return keys.map((month) => ({ month, count: counts.get(month) ?? 0 }));
}

/** Compare the latest 12 months with the 12 before. Needs a 24-month series. */
export function yearOnYear(series: { month: string; count: number }[]) {
  const last = series.slice(-12).reduce((a, s) => a + s.count, 0);
  const before = series.slice(-24, -12).reduce((a, s) => a + s.count, 0);
  return {
    last12: last,
    previous12: before,
    changePct: before === 0 ? null : Math.round(((last - before) / before) * 100),
  };
}

export type TargetLine = {
  metric: string;
  target: number;
  actual: number;
  expectedByNow: number;
  status: "ahead" | "on_track" | "behind" | "reached";
};
/** Expected progress is straight-line across the calendar year. Behind means more than 10 points under the expected share. */
export function targetLine(metric: string, target: number, actual: number, now: Date): TargetLine {
  const start = Date.UTC(now.getUTCFullYear(), 0, 1);
  const end = Date.UTC(now.getUTCFullYear() + 1, 0, 1);
  const share = (now.getTime() - start) / (end - start);
  const expectedByNow = Math.round(target * share);
  const status =
    actual >= target
      ? "reached"
      : actual >= expectedByNow * 1.1
        ? "ahead"
        : pct(actual, Math.max(1, expectedByNow)) >= 90
          ? "on_track"
          : "behind";
  return { metric, target, actual, expectedByNow, status };
}

export function targetProblem(i: { metric: string; year: number; target: number }): string | null {
  if (!isMetric(i.metric)) return "Choose what the target counts.";
  if (!Number.isInteger(i.year) || i.year < 2020 || i.year > 2100) return "Choose a valid year.";
  if (!Number.isInteger(i.target) || i.target < 0 || i.target > 1_000_000)
    return "The target must be a whole number of zero or more.";
  return null;
}
