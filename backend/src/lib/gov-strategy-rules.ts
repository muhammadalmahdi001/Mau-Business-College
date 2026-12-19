// B2 BRD-003 — strategic-plan objectives. Pure.
export const PERSPECTIVES = [
  "academic",
  "financial",
  "learner",
  "operations",
  "people",
  "compliance",
] as const;
export const STATUSES = [
  "not_started",
  "on_track",
  "at_risk",
  "off_track",
  "achieved",
  "dropped",
] as const;

export function objectiveProblem(i: {
  title: string;
  description: string;
  perspective: string;
  start: Date;
  target: Date;
  now: Date;
}): string | null {
  if (i.title.trim().length < 6) return "Give the objective a clear title.";
  if (i.description.trim().length < 30)
    return "Describe what success looks like (at least 30 characters).";
  if (!(PERSPECTIVES as readonly string[]).includes(i.perspective)) return "Choose a perspective.";
  if (i.target.getTime() <= i.start.getTime())
    return "The target date must be after the start date.";
  if (i.target.getTime() <= i.now.getTime()) return "The target date must be in the future.";
  return null;
}

export function updateProblem(i: {
  currentStatus: string;
  currentProgress: number;
  progress: number;
  status: string;
  note: string;
}): string | null {
  if (!(STATUSES as readonly string[]).includes(i.status)) return "Choose a status.";
  if (!Number.isInteger(i.progress) || i.progress < 0 || i.progress > 100)
    return "Progress is a whole number from 0 to 100.";
  if (["achieved", "dropped"].includes(i.currentStatus))
    return `This objective is already ${i.currentStatus}.`;
  if (i.status === "achieved" && i.progress !== 100)
    return "An achieved objective must be at 100%.";
  if (i.progress < i.currentProgress && i.note.trim().length < 15)
    return "Progress went down. Explain why (at least 15 characters).";
  if (["at_risk", "off_track", "dropped"].includes(i.status) && i.note.trim().length < 15)
    return "Explain why this objective is not on track (at least 15 characters).";
  if (i.note.trim().length < 5) return "Add a short note.";
  return null;
}

/** Expected progress if work were spread evenly, and whether the objective lags it by more than 20 points. */
export function expectedProgress(start: Date, target: Date, now: Date): number {
  const total = target.getTime() - start.getTime();
  if (total <= 0) return 100;
  return Math.max(0, Math.min(100, Math.round(((now.getTime() - start.getTime()) / total) * 100)));
}
export const lagging = (progress: number, status: string, start: Date, target: Date, now: Date) =>
  !["achieved", "dropped"].includes(status) && expectedProgress(start, target, now) - progress > 20;
export const overdue = (status: string, target: Date, now: Date) =>
  !["achieved", "dropped"].includes(status) && target.getTime() < now.getTime();
export const objectiveCode = (year: number, seq: number) =>
  `SP-${year}-${String(seq).padStart(2, "0")}`;
export function rollup(rows: { status: string; progress: number }[]) {
  const live = rows.filter((r) => !["dropped"].includes(r.status));
  return {
    total: rows.length,
    achieved: rows.filter((r) => r.status === "achieved").length,
    atRisk: rows.filter((r) => ["at_risk", "off_track"].includes(r.status)).length,
    averageProgress: live.length
      ? Math.round(live.reduce((a, r) => a + r.progress, 0) / live.length)
      : 0,
  };
}
