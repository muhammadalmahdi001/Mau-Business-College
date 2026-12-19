// B7 ATT-014 attachment assessment coordination: when each assessment may happen, who may assess, clashes, rescheduling. Pure.
import { DAY } from "./b6-util.js";

export const KINDS = [
  { id: "mid", label: "Mid-placement review" },
  { id: "final", label: "Final workplace assessment" },
  { id: "observation", label: "Observation of a task" },
] as const;
export const MODES = [
  { id: "on_site", label: "At the workplace" },
  { id: "virtual", label: "By video" },
] as const;
export const MAX_RESCHEDULES = 2;
export const MIN_NOTICE_DAYS = 3;
export const CLASH_MINUTES = 90;

export type Window = { start: Date; end: Date };
/** Mid review falls in the middle fifth of the placement; final in its last 21 days; observations any time while active. */
export function windowFor(kind: string, p: Window): { from: Date; to: Date } | null {
  const len = p.end.getTime() - p.start.getTime();
  if (kind === "mid")
    return {
      from: new Date(p.start.getTime() + len * 0.4),
      to: new Date(p.start.getTime() + len * 0.6),
    };
  if (kind === "final")
    return { from: new Date(Math.max(p.start.getTime(), p.end.getTime() - 21 * DAY)), to: p.end };
  if (kind === "observation") return { from: p.start, to: p.end };
  return null;
}
export function scheduleProblem(i: {
  kind: string;
  at: Date;
  mode: string;
  durationMin: number;
  placement: Window & { status: string };
  now: Date;
  hasAuthorisation: boolean;
  logbookEntries: number;
  weeksElapsed: number;
  midFeedbackIn: boolean;
  existingOfKind: number;
}): string | null {
  if (!KINDS.some((k) => k.id === i.kind)) return "Choose the type of assessment.";
  if (!MODES.some((m) => m.id === i.mode)) return "Choose where it takes place.";
  if (!["active", "pending"].includes(i.placement.status)) return "The placement is not active.";
  if (i.durationMin < 20 || i.durationMin > 240) return "Allow between 20 and 240 minutes.";
  if (!i.hasAuthorisation) return "The assessor does not hold a current assessor authorisation.";
  if (i.at.getTime() < i.now.getTime() + MIN_NOTICE_DAYS * DAY)
    return `Give at least ${MIN_NOTICE_DAYS} days' notice to the employer.`;
  const w = windowFor(i.kind, i.placement)!;
  if (i.at.getTime() < w.from.getTime() || i.at.getTime() > w.to.getTime())
    return `A ${i.kind === "mid" ? "mid-placement review" : i.kind === "final" ? "final assessment" : "observation"} must fall between ${w.from.toISOString().slice(0, 10)} and ${w.to.toISOString().slice(0, 10)}.`;
  if (i.kind !== "observation" && i.existingOfKind > 0)
    return "That assessment is already scheduled for this placement. Reschedule it instead.";
  if (i.kind === "final") {
    const need = Math.max(2, Math.floor(i.weeksElapsed * 0.5));
    if (i.logbookEntries < need)
      return `The logbook has ${i.logbookEntries} entries; at least ${need} are needed before the final assessment.`;
    if (!i.midFeedbackIn)
      return "The employer has not yet given supervisor feedback for this placement.";
  }
  return null;
}
export function clash(
  at: Date,
  durationMin: number,
  others: { scheduledAt: Date; durationMin: number }[],
) {
  const s = at.getTime() - CLASH_MINUTES * 60_000;
  const e = at.getTime() + durationMin * 60_000 + CLASH_MINUTES * 60_000;
  return others.some(
    (o) => o.scheduledAt.getTime() < e && o.scheduledAt.getTime() + o.durationMin * 60_000 > s,
  );
}
export function rescheduleProblem(count: number, status: string, newAt: Date, now: Date) {
  if (!["planned", "confirmed"].includes(status))
    return "Only an assessment that has not taken place can be moved.";
  if (count >= MAX_RESCHEDULES)
    return `This assessment has already been moved ${count} times. Cancel it and set a new one with a reason.`;
  if (newAt.getTime() < now.getTime() + MIN_NOTICE_DAYS * DAY)
    return `Give at least ${MIN_NOTICE_DAYS} days' notice.`;
  return null;
}
export function confirmProblem(at: Date, now: Date) {
  return at.getTime() - now.getTime() < 2 * DAY
    ? "Confirmation is needed at least 2 days beforehand. Reschedule instead."
    : null;
}
export function outcomeProblem(i: {
  outcome: string;
  score: number | null;
  note: string;
  at: Date;
  now: Date;
  confirmed: boolean;
}) {
  if (i.at.getTime() > i.now.getTime()) return "The assessment has not happened yet.";
  if (!["competent", "not_yet"].includes(i.outcome))
    return "Choose competent or not yet competent.";
  if (i.score !== null && (i.score < 0 || i.score > 100)) return "A score runs from 0 to 100.";
  if (i.note.trim().length < 30)
    return "Write a note of at least 30 characters about what you saw.";
  if (!i.confirmed)
    return "The employer supervisor never confirmed this assessment. Mark it as missed instead, or ask the employer to confirm.";
  return null;
}
export const missed = (status: string, at: Date, durationMin: number, now: Date) =>
  ["planned", "confirmed"].includes(status) &&
  now.getTime() > at.getTime() + durationMin * 60_000 + DAY;
