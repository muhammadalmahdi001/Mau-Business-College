import { defineService, ensure } from "../../core/service";

export interface RevisedDecisionReview {
  original: { decidedBy: string; outcome: string };
  revision: { revisedBy: string; outcome: string; revisedAt: string; reason: string };
  review: {
    reviewerId: string;
    qualifications: string[];
    reviewedAt: string;
    result: "upheld" | "overturned";
    rationale: string;
  };
  requiredQualification: string;
}
export interface RevisedDecisionOutput {
  valid: boolean;
  problems: string[];
  finalOutcome: string | null;
  independent: boolean;
}

/** An independent reviewer must confirm or overturn a revised decision: not the original assessor, not the reviser, qualified, and reviewing after the revision. */
export default defineService<RevisedDecisionReview, RevisedDecisionOutput>(
  {
    code: "POE-VER-025",
    name: "Support independent review of revised decisions",
    roles: ["internal_verifier", "external_verifier", "qa_officer"],
  },
  ({ original, revision, review, requiredQualification }, ctx) => {
    ensure(ctx.actor.id === review.reviewerId, "the review must be recorded by the reviewer");
    const problems: string[] = [];
    const independent =
      review.reviewerId !== original.decidedBy && review.reviewerId !== revision.revisedBy;
    if (review.reviewerId === original.decidedBy)
      problems.push("the reviewer made the original decision");
    if (review.reviewerId === revision.revisedBy) problems.push("the reviewer made the revision");
    if (!review.qualifications.includes(requiredQualification))
      problems.push(
        `the reviewer does not hold the required qualification '${requiredQualification}'`,
      );
    if (Date.parse(review.reviewedAt) < Date.parse(revision.revisedAt))
      problems.push("the review is dated before the revision");
    if (revision.outcome === original.outcome)
      problems.push("the revision does not change the original outcome");
    if (revision.reason.trim().length < 20)
      problems.push("the revision reason is too short to review (20+ characters)");
    if (review.rationale.trim().length < 20)
      problems.push("the review rationale needs at least 20 characters");
    const valid = problems.length === 0;
    return {
      valid,
      problems,
      finalOutcome: valid
        ? review.result === "upheld"
          ? revision.outcome
          : original.outcome
        : null,
      independent,
    };
  },
);
