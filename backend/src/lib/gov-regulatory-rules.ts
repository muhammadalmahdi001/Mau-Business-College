// B3 DIR-016 — regulatory reporting deadlines: bands, recurrence and escalation. Pure.
export const RECURRENCE = [
  { id: "none", label: "One-off" },
  { id: "monthly", label: "Every month" },
  { id: "quarterly", label: "Every quarter" },
  { id: "annual", label: "Every year" },
] as const;
export const REGULATORS = [
  "TVETA",
  "KNQA",
  "CDACC",
  "KRA",
  "NSSF",
  "NHIF or SHA",
  "ODPC",
  "Ministry of Education",
  "Other",
] as const;
const STEP: Record<string, number> = { monthly: 1, quarterly: 3, annual: 12 };

export type Band = "overdue" | "this_week" | "this_month" | "later" | "closed";
export function bandFor(status: string, due: Date, now: Date): Band {
  if (status !== "open") return "closed";
  const days = Math.floor((due.getTime() - now.getTime()) / 86_400_000);
  return days < 0 ? "overdue" : days <= 7 ? "this_week" : days <= 31 ? "this_month" : "later";
}
export const daysLeft = (due: Date, now: Date) =>
  Math.floor((due.getTime() - now.getTime()) / 86_400_000);

export function nextDueDate(due: Date, recurrence: string): Date | null {
  const n = STEP[recurrence];
  if (!n) return null;
  const d = new Date(due);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d;
}

export function createProblem(i: {
  regulator: string;
  obligation: string;
  due: Date;
  recurrence: string;
}): string | null {
  if (i.regulator.trim().length < 2) return "Name the regulator.";
  if (i.obligation.trim().length < 5)
    return "Describe what must be filed, in at least 5 characters.";
  if (Number.isNaN(i.due.getTime())) return "Choose the due date.";
  if (!RECURRENCE.some((r) => r.id === i.recurrence)) return "Choose how often this repeats.";
  return null;
}

export function closeProblem(i: {
  status: string;
  to: string;
  note: string;
  evidenceUrl?: string | null;
}): string | null {
  if (i.status !== "open") return "This obligation is already closed.";
  if (i.to !== "submitted" && i.to !== "waived") return "Choose submitted or waived.";
  if (i.to === "waived" && i.note.trim().length < 10)
    return "Say why it is waived, in at least 10 characters.";
  if (i.to === "submitted" && i.note.trim().length < 5 && !i.evidenceUrl?.trim())
    return "Add a note or a link to the filing receipt.";
  if (i.evidenceUrl && !/^https?:\/\//i.test(i.evidenceUrl.trim()))
    return "The evidence link must start with http or https.";
  return null;
}

/** Escalate to the Principal once an owner has let a deadline pass or it is 3 days away, at most once every 3 days. */
export function shouldEscalate(due: Date, lastEscalatedAt: Date | null, now: Date): boolean {
  if (daysLeft(due, now) > 3) return false;
  return !lastEscalatedAt || now.getTime() - lastEscalatedAt.getTime() >= 3 * 86_400_000;
}
