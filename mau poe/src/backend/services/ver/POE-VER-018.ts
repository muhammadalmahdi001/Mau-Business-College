import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    assessorOutcome: string;
    verifierOutcome: string;
    criterionId?: string;
    notes: string;
    priorDisagreements: number;
    escalateAfter?: number;
  },
  {
    disagreement: boolean;
    escalate: boolean;
    record?: {
      assessorOutcome: string;
      verifierOutcome: string;
      notes: string;
      at: string;
      by: string;
    };
  }
>(
  {
    code: "POE-VER-018",
    name: "Record disagreements between assessors and verifiers",
    roles: ["internal_verifier", "external_verifier", "qa_officer"],
    covers: ["POE-VER-019", "POE-VER-028"],
  },
  (i, ctx) => {
    if (i.assessorOutcome === i.verifierOutcome) return { disagreement: false, escalate: false };
    ensure(i.notes.trim().length >= 20, "document the disagreement (min 20 characters)");
    return {
      disagreement: true,
      escalate: i.priorDisagreements + 1 >= (i.escalateAfter ?? 2),
      record: {
        assessorOutcome: i.assessorOutcome,
        verifierOutcome: i.verifierOutcome,
        notes: i.notes,
        at: ctx.now().toISOString(),
        by: ctx.actor.id,
      },
    };
  },
);
