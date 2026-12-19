// B2 APP-013 — closing an application and how long its records are kept. Pure.
// POLICY ASSUMPTION (for the registrar to confirm): records of applicants who did not enrol are kept 12 months after closure
// and then flagged for a purge REVIEW; nothing is ever deleted automatically. Enrolled applicants' records move under the student record.
export const RETENTION_MONTHS: Record<string, number> = {
  withdrawn_by_applicant: 12,
  closed_by_staff: 12,
  offer_declined: 12,
  offer_expired: 12,
  enrolled: 0,
};
export const CLOSURE_KINDS = Object.keys(RETENTION_MONTHS);

export function retainUntil(closedAt: Date, months: number): Date {
  const d = new Date(closedAt.getTime());
  d.setMonth(d.getMonth() + months);
  return d;
}

export function closureProblem(input: {
  kind: string;
  reason: string;
  alreadyClosed: boolean;
  status: string;
  actorIsApplicant: boolean;
}): string | null {
  if (input.alreadyClosed) return "This application is already closed.";
  if (!CLOSURE_KINDS.includes(input.kind)) return "Choose how the application is being closed.";
  if (input.actorIsApplicant && input.kind !== "withdrawn_by_applicant")
    return "You can only withdraw your own application.";
  if (input.status === "REGISTERED" && input.kind !== "enrolled")
    return "An enrolled applicant's application cannot be closed this way.";
  if (input.reason.trim().length < 5) return "Give a reason (at least 5 characters).";
  return null;
}

export const purgeReviewDue = (
  c: { retainUntil: Date; purgeReviewedAt: Date | null; retentionMonths: number },
  now: Date,
) => c.retentionMonths > 0 && !c.purgeReviewedAt && c.retainUntil.getTime() <= now.getTime();

export function noticeText(
  kind: string,
  retainDate: Date,
  months: number,
): { subject: string; body: string } {
  const why =
    (
      {
        withdrawn_by_applicant: "You withdrew your application.",
        closed_by_staff: "Admissions closed your application.",
        offer_declined: "You declined the offer of admission.",
        offer_expired: "The offer of admission expired without a reply.",
        enrolled: "You enrolled, so your application now sits under your student record.",
      } as Record<string, string>
    )[kind] ?? "Your application was closed.";
  const keep =
    months > 0
      ? `We keep your application records until ${retainDate.toDateString()} (${months} months), then review them for removal. You may ask for earlier removal under the data protection rules.`
      : "Your records are kept under your student record.";
  return { subject: "Your application is closed", body: `${why} ${keep}` };
}
