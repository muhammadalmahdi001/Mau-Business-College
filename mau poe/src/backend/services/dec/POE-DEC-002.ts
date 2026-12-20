import { defineService } from "../../core/service";

export interface CriterionResult {
  criterionId: string;
  required: boolean;
  met: boolean | null;
}
export interface DerivedOutcome {
  outcome: "competent" | "not_yet_competent" | "pending";
  basis: string;
  unmetRequired: string[];
  pendingRequired: string[];
  derivedForRecommendationOnly: true;
}

/** Derives the competent / not-yet-competent outcome a unit's criterion results support; pending while any required criterion is undecided. */
export default defineService<
  { results: CriterionResult[]; minOptionalMet?: number },
  DerivedOutcome
>(
  {
    code: "POE-DEC-002",
    name: "Support competent/not-yet-competent outcomes where applicable",
    roles: ["internal_assessor", "rpl_assessor", "external_assessor", "internal_verifier"],
  },
  ({ results, minOptionalMet = 0 }) => {
    const req = results.filter((r) => r.required);
    const pendingRequired = req.filter((r) => r.met === null).map((r) => r.criterionId);
    const unmetRequired = req.filter((r) => r.met === false).map((r) => r.criterionId);
    const optionalMet = results.filter((r) => !r.required && r.met === true).length;
    if (unmetRequired.length)
      return {
        outcome: "not_yet_competent",
        basis: `${unmetRequired.length} required criterion/criteria not met`,
        unmetRequired,
        pendingRequired,
        derivedForRecommendationOnly: true,
      };
    if (pendingRequired.length)
      return {
        outcome: "pending",
        basis: `${pendingRequired.length} required criterion/criteria undecided`,
        unmetRequired,
        pendingRequired,
        derivedForRecommendationOnly: true,
      };
    if (optionalMet < minOptionalMet)
      return {
        outcome: "not_yet_competent",
        basis: `${optionalMet} of ${minOptionalMet} required optional criteria met`,
        unmetRequired,
        pendingRequired,
        derivedForRecommendationOnly: true,
      };
    return {
      outcome: "competent",
      basis: req.length ? "all required criteria met" : "no required criteria defined",
      unmetRequired,
      pendingRequired,
      derivedForRecommendationOnly: true,
    };
  },
);
