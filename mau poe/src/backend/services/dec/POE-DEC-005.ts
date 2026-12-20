import { defineService } from "../../core/service";

export interface CriterionDecision {
  criterionId: string;
  outcome: string;
  evidenceIds: string[];
  decidedBy: string;
}
export interface CriterionDecisionsOutput {
  complete: boolean;
  missing: string[];
  withoutEvidence: string[];
  unknownCriteria: string[];
  duplicates: string[];
  decidedByMultiple: boolean;
}

/** Where a scheme requires criterion-level decisions, checks each criterion has exactly one decision citing evidence. */
export default defineService<
  {
    required: boolean;
    criteria: Array<{ id: string; required: boolean }>;
    decisions: CriterionDecision[];
  },
  CriterionDecisionsOutput
>(
  {
    code: "POE-DEC-005",
    name: "Record criterion-level decisions where required",
    roles: ["internal_assessor", "rpl_assessor", "external_assessor"],
  },
  ({ required, criteria, decisions }) => {
    if (!required)
      return {
        complete: true,
        missing: [],
        withoutEvidence: [],
        unknownCriteria: [],
        duplicates: [],
        decidedByMultiple: false,
      };
    const ids = new Set(criteria.map((c) => c.id));
    const count = new Map<string, number>();
    decisions.forEach((d) => count.set(d.criterionId, (count.get(d.criterionId) ?? 0) + 1));
    const missing = criteria.filter((c) => c.required && !count.has(c.id)).map((c) => c.id);
    const withoutEvidence = decisions
      .filter((d) => d.evidenceIds.length === 0)
      .map((d) => d.criterionId);
    const unknownCriteria = decisions
      .filter((d) => !ids.has(d.criterionId))
      .map((d) => d.criterionId);
    const duplicates = [...count].filter(([, n]) => n > 1).map(([id]) => id);
    return {
      complete:
        !missing.length && !withoutEvidence.length && !unknownCriteria.length && !duplicates.length,
      missing,
      withoutEvidence,
      unknownCriteria,
      duplicates,
      decidedByMultiple: new Set(decisions.map((d) => d.decidedBy)).size > 1,
    };
  },
);
