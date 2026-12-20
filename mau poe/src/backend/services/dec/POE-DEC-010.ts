import { defineService, ensure, forbidden } from "../../core/service";
export default defineService<
  {
    decision: { id: string; decidedBy: string; outcome: string };
    review: {
      outcome: "confirmed" | "overturn_recommended" | "needs_more_evidence";
      reasoning: string;
      sampleBasis: string;
    };
  },
  {
    review: {
      decisionId: string;
      reviewedBy: string;
      at: string;
      outcome: string;
      reasoning: string;
      sampleBasis: string;
      originalPreserved: true;
    };
  }
>(
  {
    code: "POE-DEC-010",
    name: "Support documented review of assessment decisions",
    roles: ["internal_verifier", "qa_officer"],
  },
  ({ decision, review }, ctx) => {
    if (ctx.actor.id === decision.decidedBy)
      throw forbidden("a decision cannot be reviewed by its maker");
    ensure(review.reasoning.trim().length >= 30, "reasoning of at least 30 characters required");
    ensure(review.sampleBasis.trim().length >= 5, "state why this decision was reviewed");
    return {
      review: {
        decisionId: decision.id,
        reviewedBy: ctx.actor.id,
        at: ctx.now().toISOString(),
        outcome: review.outcome,
        reasoning: review.reasoning,
        sampleBasis: review.sampleBasis,
        originalPreserved: true as const,
      },
    };
  },
);
