import { defineService } from "../../core/service";

export interface WorkplaceAssessmentPlan {
  learnerId: string;
  assessorId: string;
  employerApproved: boolean;
  supervisorAuthorised: boolean;
  learnerAgreementSigned: boolean;
  employerAgreementSigned: boolean;
  threeWayMeetingOn?: string;
  plannedVisits: number;
  minVisits: number;
  supervisorEvidenceItems: number;
  assessorObservedItems: number;
  maxSupervisorOnlySharePct: number;
  safetyInductionDone: boolean;
}
export interface WorkplaceAssessmentOutput {
  ready: boolean;
  blockers: string[];
  warnings: string[];
  supervisorOnlySharePct: number;
}

/** Readiness check for assessing at a workplace: approvals, agreements, induction, visits and the share of evidence not seen by the assessor. */
export default defineService<{ plan: WorkplaceAssessmentPlan }, WorkplaceAssessmentOutput>(
  {
    code: "POE-ASMT-017",
    name: "Support workplace assessment",
    roles: ["internal_assessor", "programme_coordinator", "trainer", "attachment_supervisor"],
  },
  ({ plan }) => {
    const blockers: string[] = [];
    const warnings: string[] = [];
    if (!plan.employerApproved) blockers.push("workplace is not an approved assessment site");
    if (!plan.supervisorAuthorised)
      blockers.push("workplace supervisor is not authorised to contribute evidence");
    if (!plan.learnerAgreementSigned)
      blockers.push("learner has not signed the assessment agreement");
    if (!plan.employerAgreementSigned)
      blockers.push("employer has not signed the assessment agreement");
    if (!plan.safetyInductionDone) blockers.push("workplace safety induction is not recorded");
    if (plan.plannedVisits < plan.minVisits)
      blockers.push(
        `${plan.plannedVisits} visit(s) planned; at least ${plan.minVisits} are required`,
      );
    if (!plan.threeWayMeetingOn)
      warnings.push("no assessor–learner–supervisor meeting is recorded");
    const total = plan.supervisorEvidenceItems + plan.assessorObservedItems;
    const share = total ? Math.round((plan.supervisorEvidenceItems / total) * 1000) / 10 : 0;
    if (share > plan.maxSupervisorOnlySharePct)
      blockers.push(
        `${share}% of evidence rests on the supervisor alone; the limit is ${plan.maxSupervisorOnlySharePct}%`,
      );
    if (plan.assessorId === plan.learnerId)
      blockers.push("assessor and learner are the same person");
    return { ready: blockers.length === 0, blockers, warnings, supervisorOnlySharePct: share };
  },
);
