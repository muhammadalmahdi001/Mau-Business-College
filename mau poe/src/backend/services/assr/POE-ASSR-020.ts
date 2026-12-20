import { defineService } from "../../core/service";
/** Unit recommendation derived strictly from criterion-level human decisions: any not-yet-competent or undecided required criterion blocks 'competent'. */
export default defineService<
  {
    requiredCriterionIds: string[];
    decisions: Array<{ criterionId: string; outcome: string; status: string }>;
    competentValues?: string[];
    criticalCriterionIds?: string[];
  },
  { recommendation: "competent" | "not_yet_competent" | "incomplete"; reasons: string[] }
>(
  {
    code: "POE-ASSR-020",
    name: "Support unit-level competence recommendations",
    roles: ["internal_assessor", "rpl_assessor"],
    covers: ["POE-ASSR-021", "POE-DEC-006"],
  },
  ({
    requiredCriterionIds,
    decisions,
    competentValues = ["competent"],
    criticalCriterionIds = [],
  }) => {
    const reasons: string[] = [];
    const last = (id: string) => decisions.filter((d) => d.criterionId === id).pop();
    let undecided = 0;
    let nyc = 0;
    for (const id of requiredCriterionIds) {
      const d = last(id);
      if (!d) {
        undecided++;
        reasons.push(`${id}: no decision`);
      } else if (!competentValues.includes(d.outcome)) {
        nyc++;
        reasons.push(
          `${id}: ${d.outcome}${criticalCriterionIds.includes(id) ? " (critical)" : ""}`,
        );
      }
    }
    return {
      recommendation: nyc ? "not_yet_competent" : undecided ? "incomplete" : "competent",
      reasons,
    };
  },
);
