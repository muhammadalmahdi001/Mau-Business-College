import { defineService, ensure } from "../../core/service";

export interface RplRecommendation {
  learnerId: string;
  unitsRecommendedForCredit: string[];
  unitsPartial: Array<{ unitId: string; gapCriterionIds: string[] }>;
  unitsNotSupported: string[];
  rationale: string;
  trainingPlan?: string;
}
export interface RplRecommendationOutput {
  valid: boolean;
  problems: string[];
  summary: { full: number; partial: number; none: number };
  isDecision: false;
  requiresDecisionBy: "rpl_panel_or_authorised_officer";
}

/** Records an RPL assessor's recommendation: units are split into full credit, partial (with named gaps and a plan) and unsupported; it is explicitly not the credit decision. */
export default defineService<
  { recommendation: RplRecommendation; allUnitIds: string[] },
  RplRecommendationOutput
>(
  { code: "POE-RPL-012", name: "Record assessor recommendations", roles: ["rpl_assessor"] },
  ({ recommendation: r, allUnitIds }, ctx) => {
    ensure(
      ctx.actor.id !== r.learnerId,
      "an assessor cannot make a recommendation about themselves",
    );
    const problems: string[] = [];
    const all = [
      ...r.unitsRecommendedForCredit,
      ...r.unitsPartial.map((u) => u.unitId),
      ...r.unitsNotSupported,
    ];
    all
      .filter((u) => !allUnitIds.includes(u))
      .forEach((u) => problems.push(`unit ${u} is not part of the qualification`));
    all
      .filter((u, i) => all.indexOf(u) !== i)
      .forEach((u) => problems.push(`unit ${u} appears in more than one category`));
    allUnitIds
      .filter((u) => !all.includes(u))
      .forEach((u) => problems.push(`unit ${u} has no recommendation`));
    r.unitsPartial
      .filter((u) => u.gapCriterionIds.length === 0)
      .forEach((u) => problems.push(`partial unit ${u.unitId} must name the gap criteria`));
    if (r.unitsPartial.length > 0 && (r.trainingPlan ?? "").trim().length < 20)
      problems.push(
        "partial credit needs a training or supplementary-assessment plan (20+ characters)",
      );
    if (r.rationale.trim().length < 40) problems.push("the rationale needs at least 40 characters");
    return {
      valid: problems.length === 0,
      problems,
      summary: {
        full: r.unitsRecommendedForCredit.length,
        partial: r.unitsPartial.length,
        none: r.unitsNotSupported.length,
      },
      isDecision: false,
      requiresDecisionBy: "rpl_panel_or_authorised_officer",
    };
  },
);
