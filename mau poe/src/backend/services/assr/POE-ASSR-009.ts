import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    evidenceId: string;
    assessorId: string;
    learnerId: string;
    qualityChecks: { valid: boolean; sufficient: boolean; authentic: boolean; current: boolean };
    mappedCriterionIds: string[];
    comment?: string;
  },
  {
    decision: {
      evidenceId: string;
      status: "accepted";
      by: string;
      at: string;
      criterionIds: string[];
    };
  }
>(
  {
    code: "POE-ASSR-009",
    name: "Support evidence acceptance decisions",
    roles: ["internal_assessor", "rpl_assessor"],
  },
  (i, ctx) => {
    ensure(ctx.actor.id === i.assessorId, "decision must be made by the assigned assessor");
    ensure(i.assessorId !== i.learnerId, "cannot accept own evidence");
    const failed = Object.entries(i.qualityChecks)
      .filter(([, v]) => !v)
      .map(([k]) => k);
    ensure(!failed.length, `cannot accept: failed ${failed.join(", ")}`);
    ensure(
      i.mappedCriterionIds.length > 0,
      "evidence must be mapped to at least one criterion before acceptance",
    );
    return {
      decision: {
        evidenceId: i.evidenceId,
        status: "accepted" as const,
        by: ctx.actor.id,
        at: ctx.now().toISOString(),
        criterionIds: i.mappedCriterionIds,
      },
    };
  },
);
