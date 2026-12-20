import { defineService } from "../../core/service";
export default defineService<
  {
    reflection: {
      evidenceId: string;
      linkedCriteria: Array<{ criterionId: string; justification: string }>;
    };
    evidenceCriterionIds: string[];
    unitCriterionIds: string[];
  },
  { valid: boolean; problems: string[]; unmappedFromEvidence: string[] }
>(
  {
    code: "POE-REF-004",
    name: "Allow learners to connect evidence to performance criteria",
    roles: ["student"],
  },
  ({ reflection: r, evidenceCriterionIds, unitCriterionIds }) => {
    const p: string[] = [];
    if (!r.linkedCriteria.length) p.push("link at least one criterion");
    const unit = new Set(unitCriterionIds);
    for (const l of r.linkedCriteria) {
      if (!unit.has(l.criterionId)) p.push(`${l.criterionId}: not a criterion of this unit`);
      if (l.justification.trim().length < 20)
        p.push(`${l.criterionId}: explain how this evidence meets the criterion (20+ characters)`);
    }
    const linked = new Set(r.linkedCriteria.map((l) => l.criterionId));
    return {
      valid: !p.length,
      problems: p,
      unmappedFromEvidence: evidenceCriterionIds.filter((c) => !linked.has(c)),
    };
  },
);
