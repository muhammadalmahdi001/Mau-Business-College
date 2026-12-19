// B6 QMS-002 quality objectives: SMART checks, progress against the calendar, review cadence, status. Pure (no database).
import { DAY } from "./b6-util.js";

export const AREAS = [
  { id: "teaching", label: "Teaching and learning" },
  { id: "assessment", label: "Assessment" },
  { id: "student_support", label: "Student support" },
  { id: "facilities", label: "Facilities" },
  { id: "governance", label: "Governance" },
  { id: "ict", label: "ICT" },
] as const;
export const CADENCES = [
  { id: "monthly", label: "Monthly", days: 31 },
  { id: "quarterly", label: "Quarterly", days: 92 },
  { id: "annual", label: "Yearly", days: 366 },
] as const;
export const UNITS = ["percent", "count", "days", "hours", "score", "KES", "ratio"] as const;
export const cadenceDays = (c: string) => CADENCES.find((x) => x.id === c)?.days ?? 92;

export type Draft = {
  title: string;
  area: string;
  statement: string;
  measure: string;
  unit: string;
  baseline: number | null;
  target: number;
  direction: string;
  reviewEvery: string;
  startsAt: Date;
  endsAt: Date;
};
export function problem(d: Draft, now: Date): string | null {
  if (d.title.trim().length < 8) return "Give the objective a title of at least 8 characters.";
  if (!AREAS.some((a) => a.id === d.area)) return "Choose the area.";
  if (d.statement.trim().length < 30)
    return "Say what you want to achieve in at least 30 characters.";
  if (d.measure.trim().length < 15)
    return "Say exactly how it is measured (15 characters or more). “Better results” is not a measure.";
  if (!(UNITS as readonly string[]).includes(d.unit)) return "Choose the unit.";
  if (!["up", "down"].includes(d.direction)) return "Say whether the number should go up or down.";
  if (!Number.isFinite(d.target)) return "Enter a target number.";
  if (d.unit === "percent" && (d.target < 0 || d.target > 100))
    return "A percentage target must be between 0 and 100.";
  if (d.baseline !== null) {
    if (!Number.isFinite(d.baseline)) return "The starting figure is not a number.";
    if (d.direction === "up" && d.target <= d.baseline)
      return "The target must be higher than the starting figure when the number should go up.";
    if (d.direction === "down" && d.target >= d.baseline)
      return "The target must be lower than the starting figure when the number should go down.";
  }
  if (!CADENCES.some((c) => c.id === d.reviewEvery)) return "Choose how often it is reviewed.";
  if (d.endsAt.getTime() <= d.startsAt.getTime())
    return "The end date must be after the start date.";
  if (d.endsAt.getTime() - d.startsAt.getTime() < 30 * DAY)
    return "An objective needs at least 30 days.";
  if (d.endsAt.getTime() - d.startsAt.getTime() > 3 * 366 * DAY)
    return "An objective should not run longer than three years.";
  if (d.endsAt.getTime() < now.getTime()) return "The end date has already passed.";
  return null;
}
export type Reading = { value: number; asAt: Date };
/** How far from the baseline to the target the latest value has moved, as a percentage (can be below 0 or above 100). */
export function progress(
  baseline: number | null,
  target: number,
  direction: string,
  readings: Reading[],
): number | null {
  if (!readings.length) return null;
  const latest = [...readings].sort((a, b) => b.asAt.getTime() - a.asAt.getTime())[0].value;
  const start =
    baseline ?? [...readings].sort((a, b) => a.asAt.getTime() - b.asAt.getTime())[0].value;
  const span = target - start;
  if (span === 0) return latest === target ? 100 : 0;
  const p = ((latest - start) / span) * 100;
  return Math.round((direction === "down" ? p : p) * 10) / 10;
}
export const met = (target: number, direction: string, value: number) =>
  direction === "up" ? value >= target : value <= target;
export const elapsed = (startsAt: Date, endsAt: Date, now: Date) =>
  Math.max(
    0,
    Math.min(
      100,
      ((now.getTime() - startsAt.getTime()) / (endsAt.getTime() - startsAt.getTime())) * 100,
    ),
  );
/** Green when achieved or at/above the calendar pace; amber within 15 points; red below that; grey with no readings. */
export function rag(
  p: number | null,
  el: number,
  achieved: boolean,
): "achieved" | "green" | "amber" | "red" | "none" {
  if (achieved) return "achieved";
  if (p === null) return "none";
  const gap = el - p;
  return gap <= 0 ? "green" : gap <= 15 ? "amber" : "red";
}
export const nextReview = (lastAsAt: Date | null, startsAt: Date, every: string) =>
  new Date((lastAsAt ?? startsAt).getTime() + cadenceDays(every) * DAY);
export const reviewState = (next: Date, now: Date) =>
  next.getTime() < now.getTime()
    ? "overdue"
    : next.getTime() - now.getTime() <= 7 * DAY
      ? "due_soon"
      : "ok";
export function readingProblem(
  r: { value: number; asAt: Date; source: string },
  o: { startsAt: Date; unit: string },
  existing: Date[],
  now: Date,
): string | null {
  if (!Number.isFinite(r.value)) return "Enter the figure as a number.";
  if (o.unit === "percent" && (r.value < 0 || r.value > 100))
    return "A percentage must be between 0 and 100.";
  if (r.source.trim().length < 8)
    return "Say where the figure comes from, for example “Registrar results report, Term 2”.";
  if (r.asAt.getTime() > now.getTime() + DAY) return "The reading date is in the future.";
  if (r.asAt.getTime() < o.startsAt.getTime() - 31 * DAY)
    return "The reading is from before this objective began.";
  if (existing.some((e) => Math.abs(e.getTime() - r.asAt.getTime()) < DAY / 2))
    return "There is already a reading for that date.";
  return null;
}
/** Straight-line slope over the last readings, per 30 days. */
export function trend(readings: Reading[]): { perMonth: number | null; label: string } {
  const r = [...readings].sort((a, b) => a.asAt.getTime() - b.asAt.getTime()).slice(-6);
  if (r.length < 2) return { perMonth: null, label: "Not enough readings" };
  const n = r.length,
    t = r.map((x) => (x.asAt.getTime() - r[0].asAt.getTime()) / DAY),
    v = r.map((x) => x.value);
  const mt = t.reduce((a, b) => a + b, 0) / n,
    mv = v.reduce((a, b) => a + b, 0) / n;
  const den = t.reduce((a, x) => a + (x - mt) ** 2, 0);
  if (den === 0) return { perMonth: null, label: "Not enough readings" };
  const slope = (t.reduce((a, x, i) => a + (x - mt) * (v[i] - mv), 0) / den) * 30;
  const p = Math.round(slope * 100) / 100;
  return {
    perMonth: p,
    label: p === 0 ? "Flat" : p > 0 ? `Up ${p} a month` : `Down ${-p} a month`,
  };
}
export const approvalProblem = (ownerId: string, actorId: string, role: string) =>
  ownerId === actorId
    ? "You cannot approve your own objective."
    : !["QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"].includes(role)
      ? "Only the QA Officer or senior staff approve an objective."
      : null;
export const closeProblem = (
  status: string,
  outcome: string,
  note: string,
  achievedByData: boolean,
) =>
  status !== "active"
    ? `This objective is already ${status}.`
    : outcome === "achieved" && !achievedByData
      ? "The latest reading has not reached the target."
      : note.trim().length < 20
        ? "Record the reason in at least 20 characters."
        : null;
