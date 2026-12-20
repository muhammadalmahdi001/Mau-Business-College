import { defineService } from "../../core/service";
export default defineService<
  {
    criteria: Array<{ id: string; code: string; required: boolean }>;
    decisions: Array<{ criterionId: string; outcome: string; status: string }>;
    evidenceCoverage: Record<string, number>;
    minEvidencePerCriterion: number;
    openActions: number;
    openReturns: number;
  },
  { ready: boolean; blockers: string[]; criteriaDecided: number; criteriaTotal: number }
>(
  {
    code: "POE-CONT-016",
    name: "Support unit completion review",
    roles: ["internal_assessor", "trainer", "rpl_assessor", "programme_coordinator"],
  },
  ({
    criteria,
    decisions,
    evidenceCoverage,
    minEvidencePerCriterion,
    openActions,
    openReturns,
  }) => {
    const b: string[] = [];
    let decided = 0;
    for (const c of criteria.filter((x) => x.required)) {
      const d = decisions.filter((x) => x.criterionId === c.id && x.status !== "recommended").pop();
      const rec = decisions.filter((x) => x.criterionId === c.id).pop();
      if (!d && !rec) b.push(`${c.code}: no assessor decision`);
      else decided++;
      if ((evidenceCoverage[c.id] ?? 0) < minEvidencePerCriterion)
        b.push(`${c.code}: needs ${minEvidencePerCriterion} evidence item(s)`);
    }
    if (openActions) b.push(`${openActions} improvement action(s) open`);
    if (openReturns) b.push(`${openReturns} returned item(s) outstanding`);
    return {
      ready: !b.length,
      blockers: b,
      criteriaDecided: decided,
      criteriaTotal: criteria.filter((c) => c.required).length,
    };
  },
);
