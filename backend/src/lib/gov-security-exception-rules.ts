// B2 ROOT-017 — security exceptions (time-limited waivers of a control). Pure.
export const RISKS = ["low", "medium", "high", "critical"] as const;
/** Longest an exception may run, by risk. Critical exceptions are short on purpose. */
export const MAX_DAYS: Record<string, number> = { low: 365, medium: 180, high: 90, critical: 30 };

export function requestProblem(i: {
  title: string;
  control: string;
  risk: string;
  justification: string;
  compensating: string;
}): string | null {
  if (i.title.trim().length < 6) return "Give the exception a clear title.";
  if (i.control.trim().length < 3) return "Name the control being waived.";
  if (!(RISKS as readonly string[]).includes(i.risk)) return "Choose the risk level.";
  if (i.justification.trim().length < 30)
    return "Explain the business reason (at least 30 characters).";
  if (i.compensating.trim().length < 20)
    return "Describe the compensating controls that reduce the risk (at least 20 characters).";
  return null;
}

export function approveProblem(i: {
  status: string;
  approverId: string;
  requesterId: string;
  risk: string;
  expiresAt: Date;
  now: Date;
  note: string;
}): string | null {
  if (i.status !== "requested") return `This exception is already ${i.status}.`;
  if (i.approverId === i.requesterId) return "You cannot approve your own exception.";
  if (i.expiresAt.getTime() <= i.now.getTime()) return "The expiry date must be in the future.";
  const days = Math.ceil((i.expiresAt.getTime() - i.now.getTime()) / 86_400_000);
  const max = MAX_DAYS[i.risk] ?? 30;
  if (days > max) return `A ${i.risk}-risk exception can run for at most ${max} days.`;
  if (i.note.trim().length < 10) return "Record why it is approved (at least 10 characters).";
  return null;
}
export function rejectProblem(status: string, note: string): string | null {
  if (status !== "requested") return `This exception is already ${status}.`;
  return note.trim().length < 10 ? "Record why it is rejected (at least 10 characters)." : null;
}
export const state = (
  e: { status: string; expiresAt: Date | null },
  now: Date,
): { label: string; daysLeft: number | null } => {
  if (e.status !== "approved" || !e.expiresAt) return { label: e.status, daysLeft: null };
  const d = Math.ceil((e.expiresAt.getTime() - now.getTime()) / 86_400_000);
  return { label: d < 0 ? "expired" : d <= 14 ? "expiring" : "approved", daysLeft: d };
};
export const caseNumber = (year: number, seq: number) =>
  `SEX-${year}-${String(seq).padStart(3, "0")}`;
