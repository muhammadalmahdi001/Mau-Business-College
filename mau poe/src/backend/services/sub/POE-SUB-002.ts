import { defineService } from "../../core/service";
import { evidenceByCriterion } from "../../core/coverage";
import type { Criterion, Evidence } from "../../core/types";
export default defineService<
  { criteria: Criterion[]; evidence: Evidence[]; unmappedAllowed?: boolean },
  {
    missingRequired: string[];
    unmappedEvidence: string[];
    unreviewedWarnings: number;
    blocking: boolean;
  }
>(
  {
    code: "POE-SUB-002",
    name: "Identify missing required evidence",
    roles: "any",
    covers: ["POE-SUB-003", "POE-SUB-006"],
  },
  ({ criteria, evidence, unmappedAllowed }) => {
    const cov = evidenceByCriterion(criteria, evidence);
    const missing = criteria.filter((c) => c.required && !cov.get(c.id)?.length).map((c) => c.code);
    const known = new Set(criteria.map((c) => c.id));
    const un = evidence
      .filter((e) => e.status !== "withdrawn" && !e.criterionIds.some((c) => known.has(c)))
      .map((e) => e.id);
    return {
      missingRequired: missing,
      unmappedEvidence: un,
      unreviewedWarnings: evidence.filter((e) => e.tags.includes("quality-warning")).length,
      blocking: missing.length > 0 || (!unmappedAllowed && un.length > 0),
    };
  },
);
