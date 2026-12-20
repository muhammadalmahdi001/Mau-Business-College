import { defineService } from "../../core/service";
import { evidenceByCriterion } from "../../core/coverage";
import type { Criterion, Evidence } from "../../core/types";
export interface CD {
  criterionId: string;
  outcome: string;
  status: "recommended" | "final" | "corrected";
}
/** Coverage = usable evidence exists. Verified = a FINAL competent decision exists. Never conflated. */
export default defineService<
  { criteria: Criterion[]; evidence: Evidence[]; decisions: CD[]; competentValues?: string[] },
  Array<{
    criterionId: string;
    covered: boolean;
    verifiedCompetent: boolean;
    state:
      | "no_coverage"
      | "covered_unverified"
      | "verified_competent"
      | "verified_not_yet_competent"
      | "verified_without_coverage";
  }>
>(
  { code: "POE-MAP-022", name: "Distinguish coverage from verified competence", roles: "any" },
  ({ criteria, evidence, decisions, competentValues = ["competent"] }) => {
    const cov = evidenceByCriterion(criteria, evidence);
    return criteria.map((c) => {
      const covered = (cov.get(c.id)?.length ?? 0) > 0;
      const fin = decisions
        .filter((d) => d.criterionId === c.id && d.status !== "recommended")
        .pop();
      const verifiedCompetent = !!fin && competentValues.includes(fin.outcome);
      const state = fin
        ? !covered
          ? "verified_without_coverage"
          : verifiedCompetent
            ? "verified_competent"
            : "verified_not_yet_competent"
        : covered
          ? "covered_unverified"
          : "no_coverage";
      return { criterionId: c.id, covered, verifiedCompetent, state };
    });
  },
);
