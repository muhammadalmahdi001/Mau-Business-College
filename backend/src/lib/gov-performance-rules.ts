// B3 DIR-024 — institutional performance against annual targets: status, progress and the live metrics we can compute. Pure.
export const LIVE_METRICS = [
  { key: "applications", label: "Applications received this year", unit: "count" },
  { key: "admitted", label: "Applicants admitted this year", unit: "count" },
  { key: "admit_rate", label: "Share of decided applications admitted", unit: "percent" },
  { key: "staff_headcount", label: "Staff on the staff list", unit: "count" },
] as const;
export const isLive = (key: string) => LIVE_METRICS.some((m) => m.key === key);
export type Status = "green" | "amber" | "red";

/** Progress is how far the actual has got toward the target, 0 to 100 (higher is better) or how close it stays under it (lower is better). */
export function progressOf(actual: number, target: number, direction: string): number {
  if (target <= 0) return actual <= 0 ? 100 : 0;
  const p =
    direction === "lower"
      ? actual <= target
        ? 100
        : (target / actual) * 100
      : (actual / target) * 100;
  return Math.max(0, Math.min(100, Math.round(p)));
}

export function statusOf(
  actual: number,
  target: number,
  direction: string,
  amberBand: number,
): Status {
  const gap = direction === "lower" ? actual - target : target - actual;
  if (gap <= 0) return "green";
  const tolerance = Math.abs(target) * (amberBand / 100);
  return gap <= tolerance ? "amber" : "red";
}

export function targetProblem(i: {
  kpiKey: string;
  label: string;
  year: number;
  targetValue: number;
  direction: string;
  unit: string;
  amberBand: number;
  sourceKey: string;
}): string | null {
  if (!/^[a-z0-9_]{3,40}$/.test(i.kpiKey))
    return "The short code must be 3 to 40 lowercase letters, numbers or underscores.";
  if (i.label.trim().length < 3) return "Name the target.";
  if (!Number.isInteger(i.year) || i.year < 2020 || i.year > 2100) return "Choose a valid year.";
  if (!Number.isFinite(i.targetValue) || i.targetValue < 0)
    return "The target must be zero or more.";
  if (i.unit === "percent" && i.targetValue > 100)
    return "A percentage target cannot be more than 100.";
  if (i.direction !== "higher" && i.direction !== "lower")
    return "Say whether higher or lower is better.";
  if (i.unit !== "count" && i.unit !== "percent") return "Choose count or percent.";
  if (!Number.isInteger(i.amberBand) || i.amberBand < 1 || i.amberBand > 50)
    return "The amber band must be 1 to 50 percent.";
  if (i.sourceKey !== "manual" && !isLive(i.sourceKey))
    return "Choose a live figure or manual entry.";
  return null;
}

export function manualProblem(actual: number, unit: string): string | null {
  if (!Number.isFinite(actual) || actual < 0) return "Enter a figure of zero or more.";
  if (unit === "percent" && actual > 100) return "A percentage cannot be more than 100.";
  return null;
}

export type SnapshotLite = { takenOn: Date; actual: number };
/** Trend over the last two snapshots, in the direction that counts as better. */
export function trendOf(
  snaps: SnapshotLite[],
  direction: string,
): "better" | "worse" | "flat" | "none" {
  if (snaps.length < 2) return "none";
  const [a, b] = [...snaps].sort((x, y) => y.takenOn.getTime() - x.takenOn.getTime());
  if (a.actual === b.actual) return "flat";
  const up = a.actual > b.actual;
  return up === (direction === "higher") ? "better" : "worse";
}
