import { defineService } from "../../core/service";
import type { Criterion, Evidence } from "../../core/types";
export default defineService<
  { criteria: Criterion[]; evidence: Evidence[] },
  Array<{
    evidenceId: string;
    problem: "no_mapping" | "unknown_criterion";
    badCriterionIds: string[];
  }>
>(
  {
    code: "POE-MAP-016",
    name: "Identify evidence items that have no valid competency mapping",
    roles: "any",
  },
  ({ criteria, evidence }) => {
    const known = new Set(criteria.map((c) => c.id));
    const out: Array<{
      evidenceId: string;
      problem: "no_mapping" | "unknown_criterion";
      badCriterionIds: string[];
    }> = [];
    for (const e of evidence) {
      if (e.status === "withdrawn") continue;
      if (!e.criterionIds.length)
        out.push({ evidenceId: e.id, problem: "no_mapping", badCriterionIds: [] });
      else if (!e.criterionIds.some((c) => known.has(c)))
        out.push({
          evidenceId: e.id,
          problem: "unknown_criterion",
          badCriterionIds: e.criterionIds,
        });
    }
    return out;
  },
);
