import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
export default defineService<
  {
    rules: {
      baseRatePct: number;
      minPerAssessor: number;
      newAssessorBoostPct: number;
      maxRatePct: number;
      stratifyBy: Array<"assessor" | "unit" | "programme" | "learner_cohort">;
      reproducibleSeed: boolean;
    };
  },
  { valid: boolean; problems: string[]; effectiveNewAssessorRate: number }
>(
  {
    code: "POE-ADM-009",
    name: "Configure sampling rules",
    roles: ["qa_officer", "institution_admin", "internal_verifier"],
  },
  ({ rules: r }) => {
    const p = new Problems();
    p.check(r.baseRatePct > 0 && r.baseRatePct <= 100, "base rate 1-100%");
    p.check(r.minPerAssessor >= 1, "minimum per assessor >= 1");
    p.check(r.newAssessorBoostPct >= 0, "boost cannot be negative");
    p.check(
      r.maxRatePct >= r.baseRatePct && r.maxRatePct <= 100,
      "max rate must be between base rate and 100%",
    );
    p.check(r.stratifyBy.includes("assessor"), "sampling must be stratified by assessor");
    p.check(r.reproducibleSeed, "sampling must be seeded so it can be reproduced and audited");
    return {
      valid: p.ok,
      problems: p.list,
      effectiveNewAssessorRate: Math.min(r.maxRatePct, r.baseRatePct + r.newAssessorBoostPct),
    };
  },
);
