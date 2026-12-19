// B6 ATT-008 logbook review status. Pure: which weeks are due, missing, awaiting sign-off, and when a chase is allowed.
import { DAY } from "./b6-util.js";
export const SIGNOFF_DAYS = 14;
export const CHASE_GAP_DAYS = 3;
/** Weeks the trainee should have submitted by now: complete weeks since the start, up to the end date. */
export const expectedWeeks = (start: Date, end: Date, now: Date) => {
  const to = Math.min(now.getTime(), end.getTime());
  return Math.max(0, Math.floor((to - start.getTime()) / (7 * DAY)));
};
export const totalWeeks = (start: Date, end: Date) =>
  Math.max(1, Math.ceil((end.getTime() - start.getTime()) / (7 * DAY)));
export type Entry = { weekNumber: number; submittedAt: Date; supervisorSignOff: boolean };
export type Review = {
  expected: number;
  submitted: number;
  missingWeeks: number[];
  unsigned: number;
  overdueSignoff: number;
  oldestUnsignedDays: number | null;
  state: "on_track" | "behind" | "stalled" | "complete" | "not_started";
};
export function review(
  start: Date,
  end: Date,
  entries: Entry[],
  now: Date,
  status: string,
): Review {
  const expected = expectedWeeks(start, end, now);
  const have = new Set(entries.map((e) => e.weekNumber));
  const missingWeeks = Array.from({ length: expected }, (_, i) => i + 1).filter(
    (w) => !have.has(w),
  );
  const unsigned = entries.filter((e) => !e.supervisorSignOff);
  const ages = unsigned.map((e) => Math.floor((now.getTime() - e.submittedAt.getTime()) / DAY));
  const overdue = ages.filter((a) => a > SIGNOFF_DAYS).length;
  const total = totalWeeks(start, end);
  const state =
    now < start
      ? "not_started"
      : have.size >= total && unsigned.length === 0
        ? "complete"
        : missingWeeks.length >= 3 || overdue >= 2
          ? "stalled"
          : missingWeeks.length > 0 || overdue > 0
            ? "behind"
            : "on_track";
  void status;
  return {
    expected,
    submitted: entries.length,
    missingWeeks,
    unsigned: unsigned.length,
    overdueSignoff: overdue,
    oldestUnsignedDays: ages.length ? Math.max(...ages) : null,
    state,
  };
}
export const chaseProblem = (lastChase: Date | null, now: Date, state: string) =>
  state === "on_track" || state === "complete" || state === "not_started"
    ? "Nothing to chase for this placement."
    : lastChase && now.getTime() - lastChase.getTime() < CHASE_GAP_DAYS * DAY
      ? `Chased ${Math.ceil((now.getTime() - lastChase.getTime()) / DAY)} day(s) ago. Wait ${CHASE_GAP_DAYS} days between reminders.`
      : null;
export const chaseText = (r: Review, name: string) =>
  [
    r.missingWeeks.length
      ? `${name} has not submitted logbook week${r.missingWeeks.length > 1 ? "s" : ""} ${r.missingWeeks.join(", ")}.`
      : "",
    r.unsigned
      ? `${r.unsigned} submitted week${r.unsigned > 1 ? "s are" : " is"} waiting for the supervisor's sign-off${r.oldestUnsignedDays ? ` (the oldest for ${r.oldestUnsignedDays} days)` : ""}.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
