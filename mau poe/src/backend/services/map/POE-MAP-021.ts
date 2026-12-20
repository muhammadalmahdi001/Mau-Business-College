import { defineService, ensure } from "../../core/service";
import { evidenceByCriterion } from "../../core/coverage";
import type { Criterion, Evidence } from "../../core/types";
export interface In {
  criteria: Criterion[];
  evidence: Evidence[];
  thresholds: { unit?: Record<string, number>; default: number; minEvidencePerCriterion?: number };
}
export default defineService<
  In,
  Array<{
    unitId: string;
    coveredPct: number;
    threshold: number;
    met: boolean;
    shortCriteria: string[];
  }>
>(
  {
    code: "POE-MAP-021",
    name: "Support configurable competency coverage thresholds",
    roles: "any",
  },
  ({ criteria, evidence, thresholds }) => {
    ensure(thresholds.default >= 0 && thresholds.default <= 100, "threshold must be 0..100");
    const min = thresholds.minEvidencePerCriterion ?? 1;
    const cov = evidenceByCriterion(criteria, evidence);
    const units = [...new Set(criteria.map((c) => c.unitId))];
    return units.map((u) => {
      const cs = criteria.filter((c) => c.unitId === u && c.required);
      const ok = cs.filter((c) => (cov.get(c.id)?.length ?? 0) >= min);
      const pct = cs.length ? Math.round((ok.length / cs.length) * 1000) / 10 : 100;
      const th = thresholds.unit?.[u] ?? thresholds.default;
      return {
        unitId: u,
        coveredPct: pct,
        threshold: th,
        met: pct >= th,
        shortCriteria: cs.filter((c) => !ok.includes(c)).map((c) => c.id),
      };
    });
  },
);
