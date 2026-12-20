import { defineService, ensure } from "../../core/service";

export interface ReassessmentRecommendation {
  scope: { unitIds: string[]; criterionIds: string[] };
  method: "remark_existing_evidence" | "new_observation" | "oral_questioning" | "full_reassessment";
  assessorId: string;
  dueOn: string;
  rationale: string;
}
export interface ReassessmentOutput {
  valid: boolean;
  problems: string[];
  changesOutcomeItself: false;
  requiresDecisionBy: "appeal_panel_chair";
}

/** Records a reassessment recommendation from an upheld appeal: independent assessor, defined scope and a date; the recommendation itself never changes the outcome. */
export default defineService<
  {
    overallFinding: "upheld" | "partly_upheld" | "not_upheld";
    recommendation: ReassessmentRecommendation;
    originalAssessorId: string;
    verifierId?: string;
    asOf: string;
    qualifiedAssessorIds: string[];
  },
  ReassessmentOutput
>(
  {
    code: "POE-APPEAL-010",
    name: "Support reassessment recommendations",
    roles: ["qa_officer", "programme_coordinator", "internal_verifier"],
  },
  ({
    overallFinding,
    recommendation: r,
    originalAssessorId,
    verifierId,
    asOf,
    qualifiedAssessorIds,
  }) => {
    ensure(
      overallFinding !== "not_upheld",
      "a reassessment can be recommended only when a ground was upheld",
    );
    const problems: string[] = [];
    if (r.assessorId === originalAssessorId)
      problems.push("the reassessor must not be the original assessor");
    if (verifierId && r.assessorId === verifierId)
      problems.push("the reassessor must not be the verifier of the original decision");
    if (!qualifiedAssessorIds.includes(r.assessorId))
      problems.push("the reassessor is not on the qualified list");
    if (r.scope.criterionIds.length === 0 && r.scope.unitIds.length === 0)
      problems.push("define the scope: units or criteria to be reassessed");
    if (Date.parse(r.dueOn) <= Date.parse(asOf))
      problems.push("the due date must be in the future");
    if (r.rationale.trim().length < 30) problems.push("the rationale needs at least 30 characters");
    if (
      r.method === "remark_existing_evidence" &&
      r.scope.criterionIds.length > 0 &&
      r.scope.unitIds.length === 0 &&
      r.scope.criterionIds.length > 10
    )
      problems.push("re-marking more than ten criteria should be scoped by unit");
    return {
      valid: problems.length === 0,
      problems,
      changesOutcomeItself: false,
      requiresDecisionBy: "appeal_panel_chair",
    };
  },
);
