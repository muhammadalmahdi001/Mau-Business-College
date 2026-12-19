// B6 TVC-007 regulatory deadline calendar. Pure: cadence rolling, lead-time clocks, evidence rules.
import { DAY } from "./b6-util.js";
export const BODIES = [
  "TVETA",
  "KNQA",
  "ODPC",
  "KRA",
  "NITA",
  "NSSF",
  "SHA",
  "Ministry of Education",
  "County government",
  "Other",
] as const;
export const CADENCES = [
  { id: "once", label: "One-off" },
  { id: "monthly", label: "Every month" },
  { id: "quarterly", label: "Every quarter" },
  { id: "annual", label: "Every year" },
] as const;
export const STATUSES = ["upcoming", "submitted", "waived"] as const;
export function problem(
  d: { body: string; obligation: string; cadence: string; dueAt: Date; leadDays: number },
  now: Date,
): string | null {
  if (!(BODIES as readonly string[]).includes(d.body))
    return "Choose the body the obligation is owed to.";
  if (d.obligation.trim().length < 10) return "Describe the obligation in at least 10 characters.";
  if (!CADENCES.some((c) => c.id === d.cadence)) return "Choose how often it repeats.";
  if (!Number.isInteger(d.leadDays) || d.leadDays < 3 || d.leadDays > 120)
    return "Warn between 3 and 120 days ahead.";
  if (d.dueAt.getTime() < now.getTime() - 365 * DAY)
    return "That due date is more than a year ago.";
  return null;
}
export function rollForward(due: Date, cadence: string): Date | null {
  const y = due.getUTCFullYear(),
    m = due.getUTCMonth(),
    day = due.getUTCDate();
  const mk = (mm: number) => {
    const last = new Date(Date.UTC(y, mm + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, mm, Math.min(day, last), due.getUTCHours()));
  };
  if (cadence === "monthly") return mk(m + 1);
  if (cadence === "quarterly") return mk(m + 3);
  if (cadence === "annual") return mk(m + 12);
  return null;
}
export function clock(status: string, due: Date, lead: number, now: Date) {
  if (status !== "upcoming") return { state: status, days: 0 };
  const d = Math.ceil((due.getTime() - now.getTime()) / DAY);
  return {
    state:
      d < 0 ? "overdue" : d <= Math.min(lead, 7) ? "urgent" : d <= lead ? "approaching" : "later",
    days: d,
  };
}
export function submitProblem(
  ref: string,
  evidence: string,
  submittedAt: Date,
  due: Date,
  now: Date,
  lateNote: string,
): string | null {
  if (ref.trim().length < 3) return "Enter the reference, receipt or acknowledgement number.";
  if (evidence.trim().length < 10) return "Say where the evidence is kept (10 characters or more).";
  if (submittedAt.getTime() > now.getTime() + DAY) return "The submission date is in the future.";
  if (submittedAt.getTime() > due.getTime() + DAY && lateNote.trim().length < 15)
    return "This was submitted late. Say why (15 characters or more).";
  return null;
}
export const waiveProblem = (note: string) =>
  note.trim().length < 20 ? "Record who waived it and why (20 characters or more)." : null;
/** Dates that fall within a month grid. */
export const monthOf = <T extends { dueAt: Date }>(rows: T[], year: number, month: number): T[] =>
  rows.filter((r) => r.dueAt.getUTCFullYear() === year && r.dueAt.getUTCMonth() === month);
