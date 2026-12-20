import { defineService, ensure } from "../../core/service";
import type { Decision } from "../../core/types";
/** Builds a decision record stamped with the authenticated decision-maker and server time (client-supplied identity/time is ignored). */
export default defineService<
  {
    id: string;
    portfolioId: string;
    unitId?: string;
    criterionId?: string;
    outcome: string;
    allowedOutcomes: string[];
    toolId?: string;
    toolVersion?: string;
    rationale: string;
    evidenceIds: string[];
    asRecommendation: boolean;
    clientDecidedBy?: string;
    clientDecidedAt?: string;
  },
  { decision: Decision; ignored: string[] }
>(
  {
    code: "POE-DEC-004",
    name: "Record the decision-maker and decision timestamp",
    roles: ["internal_assessor", "rpl_assessor", "internal_verifier", "programme_coordinator"],
    covers: ["POE-DEC-005", "POE-DEC-007", "POE-DEC-008"],
  },
  (i, ctx) => {
    ensure(
      i.allowedOutcomes.includes(i.outcome),
      `outcome '${i.outcome}' is not in the configured vocabulary`,
    );
    ensure(!!i.unitId || !!i.criterionId, "decision must target a unit or a criterion");
    ensure(i.rationale.trim().length >= 20, "rationale of at least 20 characters is required");
    ensure(i.evidenceIds.length > 0, "cite the evidence supporting the decision");
    ensure(!!i.toolId && !!i.toolVersion, "record the assessment tool and version used");
    const ignored: string[] = [];
    if (i.clientDecidedBy && i.clientDecidedBy !== ctx.actor.id) ignored.push("clientDecidedBy");
    if (i.clientDecidedAt) ignored.push("clientDecidedAt");
    return {
      decision: {
        id: i.id,
        portfolioId: i.portfolioId,
        unitId: i.unitId,
        criterionId: i.criterionId,
        outcome: i.outcome,
        decidedBy: ctx.actor.id,
        decidedAt: ctx.now().toISOString(),
        toolId: i.toolId,
        toolVersion: i.toolVersion,
        rationale: i.rationale.trim(),
        evidenceIds: i.evidenceIds,
        status: i.asRecommendation ? "recommended" : "final",
      },
      ignored,
    };
  },
);
