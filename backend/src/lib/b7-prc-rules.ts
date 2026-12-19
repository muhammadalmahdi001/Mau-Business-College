// B7 QMS-020 policy review cycles: review intervals by category, due state, outcome rules. Pure (no database).
import { DAY } from "./b6-util.js";

export const DEFAULT_MONTHS: Record<string, number> = {
  safeguarding: 12,
  it: 12,
  financial: 12,
  hr: 24,
  academic: 24,
  other: 36,
};
export const OUTCOMES = [
  { id: "reaffirm", label: "Still right: keep as it is" },
  { id: "revise", label: "Needs changes: revise" },
  { id: "retire", label: "No longer needed: retire" },
] as const;
export const intervalFor = (category: string) => DEFAULT_MONTHS[category] ?? 36;
export const addMonths = (d: Date, n: number) => {
  const x = new Date(d.getTime());
  x.setUTCMonth(x.getUTCMonth() + n);
  return x;
};
export type DueState = "overdue" | "due_soon" | "on_track";
export function dueState(next: Date, now: Date): DueState {
  const days = Math.floor((next.getTime() - now.getTime()) / DAY);
  return days < 0 ? "overdue" : days <= 60 ? "due_soon" : "on_track";
}
export function intervalProblem(m: number) {
  return !Number.isInteger(m) || m < 6 || m > 60
    ? "A review interval must be between 6 and 60 months."
    : null;
}
/** The reviewer must not be the policy owner, and the owner must be consulted for a revision. */
export function openProblem(ownerId: string, reviewerId: string, dueAt: Date, now: Date) {
  if (ownerId === reviewerId) return "The reviewer must be someone other than the policy owner.";
  if (dueAt.getTime() < now.getTime() - DAY) return "The review deadline has already passed.";
  if (dueAt.getTime() > now.getTime() + 120 * DAY) return "Set a deadline within 120 days.";
  return null;
}
export function completeProblem(i: {
  outcome: string;
  summary: string;
  consulted: string[];
  revisionPlan?: string | null;
  revisionDue?: Date | null;
  now: Date;
}) {
  if (!OUTCOMES.some((o) => o.id === i.outcome)) return "Choose the outcome.";
  if (i.summary.trim().length < 40)
    return "Summarise what was checked and found in at least 40 characters.";
  if (i.consulted.length < 1) return "Record at least one group that was consulted.";
  if (i.outcome === "revise") {
    if ((i.revisionPlan ?? "").trim().length < 30)
      return "Describe the changes needed in at least 30 characters.";
    if (!i.revisionDue) return "Give a date for the revised policy.";
    if (i.revisionDue.getTime() < i.now.getTime()) return "The revision date has passed.";
    if (i.revisionDue.getTime() > i.now.getTime() + 180 * DAY)
      return "The revision should be ready within 180 days.";
  }
  return null;
}
/** Retiring and revising a policy are approved by a person who was not the reviewer. */
export const needsApproval = (outcome: string) => outcome === "revise" || outcome === "retire";
export function approveProblem(reviewerId: string, approverId: string) {
  return reviewerId === approverId
    ? "Approval must come from someone other than the reviewer."
    : null;
}
export const CONSULTEES = [
  { id: "trainers", label: "Trainers" },
  { id: "students", label: "Student representatives" },
  { id: "hods", label: "Heads of department" },
  { id: "legal", label: "Legal adviser" },
  { id: "board", label: "Board committee" },
  { id: "employers", label: "Employers" },
  { id: "staff", label: "Support staff" },
] as const;
