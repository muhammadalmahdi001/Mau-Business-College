import { defineService } from "../../core/service";
export default defineService<
  {
    standard: { criterionIds: string[]; conditions: string[]; criticalAspects: string[] };
    adjusted: {
      criterionIds: string[];
      conditions: string[];
      criticalAspects: string[];
      changes: Array<{ field: string; description: string }>;
    };
  },
  {
    equivalent: boolean;
    dropped: { criteria: string[]; conditions: string[]; criticalAspects: string[] };
    allowedChanges: string[];
  }
>(
  {
    code: "POE-ACC-013",
    name: "Preserve equivalent assessment requirements when adjustments are made",
    roles: ["internal_assessor", "internal_verifier", "qa_officer"],
  },
  ({ standard: s, adjusted: a }) => {
    const miss = (x: string[], y: string[]) => x.filter((i) => !y.includes(i));
    const d = {
      criteria: miss(s.criterionIds, a.criterionIds),
      conditions: miss(s.conditions, a.conditions),
      criticalAspects: miss(s.criticalAspects, a.criticalAspects),
    };
    return {
      equivalent: !d.criteria.length && !d.criticalAspects.length && !d.conditions.length,
      dropped: d,
      allowedChanges: a.changes.map((c) => c.field),
    };
  },
);
