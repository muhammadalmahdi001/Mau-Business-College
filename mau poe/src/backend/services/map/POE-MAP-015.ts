import { defineService } from "../../core/service";
import { evidenceByCriterion } from "../../core/coverage";
import type { Criterion, Evidence } from "../../core/types";
export default defineService<
  { criteria: Criterion[]; evidence: Evidence[]; requiredOnly?: boolean },
  Array<{
    criterionId: string;
    code: string;
    unitId: string;
    reason: "no_evidence" | "only_unusable_evidence";
  }>
>(
  {
    code: "POE-MAP-015",
    name: "Identify performance criteria with no supporting evidence",
    roles: "any",
  },
  ({ criteria, evidence, requiredOnly = true }) => {
    const cov = evidenceByCriterion(criteria, evidence);
    const any = new Set(evidence.flatMap((e) => e.criterionIds));
    return criteria
      .filter((c) => (!requiredOnly || c.required) && (cov.get(c.id)?.length ?? 0) === 0)
      .map((c) => ({
        criterionId: c.id,
        code: c.code,
        unitId: c.unitId,
        reason: any.has(c.id) ? ("only_unusable_evidence" as const) : ("no_evidence" as const),
      }));
  },
);
