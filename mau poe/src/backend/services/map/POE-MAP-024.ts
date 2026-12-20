import { defineService } from "../../core/service";
import { evidenceByCriterion } from "../../core/coverage";
import type { Criterion, Evidence, Unit } from "../../core/types";
export default defineService<
  { units: Unit[]; criteria: Criterion[]; evidence: Evidence[] },
  Array<{
    unitId: string;
    unitCode: string;
    criteriaTotal: number;
    criteriaCovered: number;
    evidenceCount: number;
    uncovered: string[];
  }>
>(
  { code: "POE-MAP-024", name: "Generate unit-by-unit evidence coverage reports", roles: "any" },
  ({ units, criteria, evidence }) => {
    const cov = evidenceByCriterion(criteria, evidence);
    return units.map((u) => {
      const cs = criteria.filter((c) => c.unitId === u.id);
      const ids = new Set(cs.flatMap((c) => (cov.get(c.id) ?? []).map((e) => e.id)));
      const unc = cs.filter((c) => !cov.get(c.id)?.length).map((c) => c.code);
      return {
        unitId: u.id,
        unitCode: u.code,
        criteriaTotal: cs.length,
        criteriaCovered: cs.length - unc.length,
        evidenceCount: ids.size,
        uncovered: unc,
      };
    });
  },
);
