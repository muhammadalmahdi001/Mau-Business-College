// Pure grading rules (no database imports) — see grade-lock.ts for how they are applied.
export const UNDER_REVIEW_MESSAGE =
  "These results are with the examination office for approval, so marks are frozen. Ask them to send the results back if something needs correcting.";
export const MARKS_LOCKED_MESSAGE =
  "These results are approved. Request a results amendment instead — an examination officer must approve any change to an approved mark.";

export type GradingDecision =
  | { ok: true }
  | { ok: false; status: number; message: string; code: string };

/** Pure decision. `teaches` only matters for trainers; exam officers and super admins grade across courses. */
export function decideGrading(input: {
  role: string;
  teaches: boolean;
  resultsApprovedAt: Date | null | undefined;
  resultsSubmittedForApprovalAt?: Date | null;
}): GradingDecision {
  if (input.role === "TRAINER" && !input.teaches)
    return {
      ok: false,
      status: 403,
      message: "You don't teach this course.",
      code: "NOT_YOUR_COURSE",
    };
  if (input.resultsApprovedAt)
    return { ok: false, status: 409, message: MARKS_LOCKED_MESSAGE, code: "RESULTS_APPROVED" };
  // A12 (EXM030): a trainer cannot change marks while the examination office is reviewing them (approving different numbers from the ones submitted).
  if (input.role === "TRAINER" && input.resultsSubmittedForApprovalAt)
    return { ok: false, status: 409, message: UNDER_REVIEW_MESSAGE, code: "UNDER_REVIEW" };
  return { ok: true };
}
