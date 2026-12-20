import { defineService, ensure, forbidden } from "../../core/service";
export default defineService<
  {
    appeal: { id: string; learnerId: string; reviewerId: string; originalDecisionId: string };
    outcome: "upheld" | "partially_upheld" | "dismissed";
    findings: string;
    reassessmentRecommended?: boolean;
  },
  {
    record: {
      appealId: string;
      outcome: string;
      findings: string;
      decidedBy: string;
      decidedAt: string;
      originalDecisionPreserved: true;
      nextStep: "reassessment" | "none";
    };
  }
>(
  {
    code: "POE-APPEAL-009",
    name: "Record the authorised appeal outcome",
    roles: ["qa_officer", "programme_coordinator", "institution_admin"],
    covers: ["POE-APPEAL-008", "POE-APPEAL-010", "POE-APPEAL-012"],
  },
  ({ appeal, outcome, findings, reassessmentRecommended }, ctx) => {
    if (ctx.actor.id !== appeal.reviewerId)
      throw forbidden("only the assigned independent reviewer may record the outcome");
    ensure(findings.trim().length >= 50, "findings of at least 50 characters required");
    return {
      record: {
        appealId: appeal.id,
        outcome,
        findings,
        decidedBy: ctx.actor.id,
        decidedAt: ctx.now().toISOString(),
        originalDecisionPreserved: true,
        nextStep: outcome !== "dismissed" && reassessmentRecommended ? "reassessment" : "none",
      },
    };
  },
);
