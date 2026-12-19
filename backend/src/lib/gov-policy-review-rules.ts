// B3 BRD-016 — policy review schedules: when each policy is next due and what a review outcome does to the schedule. Pure.
export const CYCLES = [
  { months: 6, label: "Every 6 months" },
  { months: 12, label: "Every year" },
  { months: 24, label: "Every 2 years" },
  { months: 36, label: "Every 3 years" },
] as const;
export const OUTCOMES = [
  { id: "reaffirmed", label: "Still fit for purpose" },
  { id: "revised", label: "Revised" },
  { id: "retired", label: "Retired" },
] as const;

export const addMonths = (d: Date, n: number) => {
  const x = new Date(d);
  x.setUTCMonth(x.getUTCMonth() + n);
  return x;
};
export type Band = "overdue" | "due_soon" | "on_track";
export function bandFor(nextReviewAt: Date, now: Date, soonDays = 30): Band {
  const days = Math.floor((nextReviewAt.getTime() - now.getTime()) / 86_400_000);
  return days < 0 ? "overdue" : days <= soonDays ? "due_soon" : "on_track";
}
export const daysUntil = (d: Date, now: Date) =>
  Math.floor((d.getTime() - now.getTime()) / 86_400_000);

export function scheduleProblem(i: {
  title: string;
  cycleMonths: number;
  nextReviewAt: Date;
  now: Date;
}): string | null {
  if (i.title.trim().length < 3) return "Name the policy.";
  if (!Number.isInteger(i.cycleMonths) || i.cycleMonths < 1 || i.cycleMonths > 60)
    return "The review cycle must be between 1 and 60 months.";
  if (Number.isNaN(i.nextReviewAt.getTime())) return "Choose the next review date.";
  if (i.nextReviewAt.getTime() < i.now.getTime() - 3650 * 86_400_000)
    return "That review date is too far in the past.";
  return null;
}

export function outcomeProblem(i: {
  status: string;
  outcome: string;
  note: string;
  ownerId: string;
  actorId: string;
  actorIsExec: boolean;
}): string | null {
  if (i.status !== "active") return "This policy is no longer on the schedule.";
  if (!OUTCOMES.some((o) => o.id === i.outcome)) return "Choose an outcome.";
  if (i.note.trim().length < 10) return "Record what the review found, in at least 10 characters.";
  if (i.ownerId !== i.actorId && !i.actorIsExec)
    return "Only the policy owner or the Principal can record a review.";
  return null;
}

/** New due date after an outcome. Retiring takes the policy off the schedule. */
export function nextDue(outcome: string, reviewedAt: Date, cycleMonths: number): Date | null {
  return outcome === "retired" ? null : addMonths(reviewedAt, cycleMonths);
}

/** Reminder cadence: first at 30 days before, then weekly once overdue, never twice in 7 days. */
export function shouldRemind(nextReviewAt: Date, lastReminderAt: Date | null, now: Date): boolean {
  const band = bandFor(nextReviewAt, now);
  if (band === "on_track") return false;
  if (!lastReminderAt) return true;
  return now.getTime() - lastReminderAt.getTime() >= 7 * 86_400_000;
}
