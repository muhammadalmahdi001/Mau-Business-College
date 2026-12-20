import { defineService } from "../../core/service";
import { evidenceByCriterion } from "../../core/coverage";
import type { Criterion, Evidence } from "../../core/types";
export default defineService<
  {
    units: Array<{ id: string; code: string }>;
    criteria: Criterion[];
    evidence: Evidence[];
    cohort?: Array<{ learnerId: string; evidence: Evidence[] }>;
  },
  Array<{
    unitCode: string;
    missingCriteria: string[];
    missingCount: number;
    totalRequired: number;
  }>
>(
  {
    code: "POE-REP-007",
    name: "Report missing evidence by unit",
    roles: "any",
    covers: ["POE-REP-008"],
  },
  ({ units, criteria, evidence }) => {
    const cov = evidenceByCriterion(criteria, evidence);
    return units.map((u) => {
      const req = criteria.filter((c) => c.unitId === u.id && c.required);
      const miss = req
        .filter((c) => !cov.get(c.id)?.length)
        .map((c) => c.code)
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      return {
        unitCode: u.code,
        missingCriteria: miss,
        missingCount: miss.length,
        totalRequired: req.length,
      };
    });
  },
);
