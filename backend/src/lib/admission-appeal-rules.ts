// B2 ADS-019 — admission-decision appeals. Pure.
export const APPEAL_WINDOW_DAYS = 14;
export const APPEALABLE = ["REJECTED", "WAITLISTED"] as const;
export const OPEN_APPEAL = ["filed", "in_review"] as const;

export function windowEnds(decidedAt: Date): Date {
  return new Date(decidedAt.getTime() + APPEAL_WINDOW_DAYS * 86_400_000);
}

export function fileProblem(input: {
  status: string;
  decidedAt: Date;
  now: Date;
  hasOpenAppeal: boolean;
  priorAppeals: number;
  grounds: string;
  closed: boolean;
}): string | null {
  if (!(APPEALABLE as readonly string[]).includes(input.status))
    return "Only a rejected or waitlisted application can be appealed.";
  if (input.hasOpenAppeal) return "You already have an appeal being reviewed.";
  if (input.priorAppeals >= 1) return "An admission decision can be appealed once.";
  if (input.now.getTime() > windowEnds(input.decidedAt).getTime())
    return `The appeal window closed ${APPEAL_WINDOW_DAYS} days after the decision.`;
  if (input.grounds.trim().length < 30) return "Explain your grounds in at least 30 characters.";
  return null;
}

/** Reviewer must not be the person who made the original decision, nor the applicant. */
export function reviewerProblem(input: {
  reviewerId: string;
  decisionById: string | null;
  filedById: string;
}): string | null {
  if (input.reviewerId === input.decisionById)
    return "The person who made the original decision cannot review the appeal.";
  if (input.reviewerId === input.filedById) return "You cannot review your own appeal.";
  return null;
}

const NEXT: Record<string, string[]> = {
  filed: ["in_review", "withdrawn"],
  in_review: ["upheld", "dismissed", "referred", "withdrawn"],
  referred: ["upheld", "dismissed", "withdrawn"],
};

export function transitionProblem(from: string, to: string, note: string): string | null {
  if (!(NEXT[from] ?? []).includes(to))
    return `An appeal that is ${from.replace("_", " ")} cannot become ${to.replace("_", " ")}.`;
  if (["upheld", "dismissed", "referred"].includes(to) && note.trim().length < 10)
    return "Write the reasons for this outcome (at least 10 characters).";
  return null;
}

export const isOpenAppeal = (s: string) =>
  (OPEN_APPEAL as readonly string[]).includes(s) || s === "referred";
