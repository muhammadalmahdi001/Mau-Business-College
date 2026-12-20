import { defineService } from "../../core/service";
import type { Evidence } from "../../core/types";
export interface Rule {
  criterionId: string;
  minItems: number;
  minDistinctSources?: number;
  requireObservedItem?: boolean;
}
export default defineService<
  { rules: Rule[]; evidence: Evidence[]; observedKinds?: string[] },
  Array<{ criterionId: string; sufficient: boolean; reasons: string[] }>
>(
  {
    code: "POE-QUAL-002",
    name: "Assess evidence sufficiency against configured criteria",
    roles: ["internal_assessor", "internal_verifier", "rpl_assessor", "trainer"],
  },
  ({
    rules,
    evidence,
    observedKinds = ["observation", "demonstration", "supervisor_observation"],
  }) =>
    rules.map((r) => {
      const ev = evidence.filter(
        (e) =>
          e.criterionIds.includes(r.criterionId) && ["submitted", "accepted"].includes(e.status),
      );
      const reasons: string[] = [];
      if (ev.length < r.minItems) reasons.push(`needs ${r.minItems} items, has ${ev.length}`);
      if (r.minDistinctSources && new Set(ev.map((e) => e.source)).size < r.minDistinctSources)
        reasons.push(`needs ${r.minDistinctSources} distinct sources`);
      if (r.requireObservedItem && !ev.some((e) => observedKinds.includes(e.kind)))
        reasons.push("needs at least one observed/demonstrated item");
      return { criterionId: r.criterionId, sufficient: !reasons.length, reasons };
    }),
);
