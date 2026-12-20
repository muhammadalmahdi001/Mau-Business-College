import { defineService, forbidden } from "../../core/service";
import type { Decision } from "../../core/types";
/** Revising a decision appends a new 'corrected' record that points at the original; the original is never mutated or deleted. */
export default defineService<
  {
    history: Decision[];
    targetId: string;
    revised: Pick<Decision, "outcome" | "rationale" | "evidenceIds">;
    newId: string;
    reviewerId?: string;
  },
  Decision[]
>(
  {
    code: "POE-VER-024",
    name: "Prevent the original assessment record from being silently overwritten",
    roles: ["internal_verifier", "qa_officer", "internal_assessor", "programme_coordinator"],
    covers: ["POE-DEC-011", "POE-DEC-012", "POE-ADM-025"],
  },
  ({ history, targetId, revised, newId, reviewerId }, ctx) => {
    const orig = history.find((d) => d.id === targetId);
    if (!orig) throw forbidden("target decision not found in history");
    if (!revised.rationale || revised.rationale.trim().length < 20)
      throw forbidden("a documented rationale of at least 20 characters is required");
    if (reviewerId && reviewerId === orig.decidedBy)
      throw forbidden("revised decisions require independent review");
    return [
      ...history,
      {
        ...orig,
        id: newId,
        outcome: revised.outcome,
        rationale: revised.rationale,
        evidenceIds: revised.evidenceIds,
        status: "corrected",
        decidedBy: ctx.actor.id,
        decidedAt: ctx.now().toISOString(),
      },
    ];
  },
);
