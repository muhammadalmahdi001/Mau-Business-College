import { defineService } from "../../core/service";

export interface EmployerApproval {
  employerId: string;
  approved: boolean;
  approvalRef?: string;
  approvedFrom?: string;
  approvedTo?: string;
  suspendedOn?: string;
  scopeQualificationIds: string[];
}
export interface EmployerLinkOutput {
  linkable: boolean;
  reasons: string[];
}

/** Confirms evidence can be tied to a workplace: the employer was approved, unsuspended and in scope for the qualification on the day the work was done. */
export default defineService<
  { employer: EmployerApproval; evidenceDate: string; qualificationId: string },
  EmployerLinkOutput
>(
  {
    code: "POE-WORK-002",
    name: "Link evidence to an approved employer or workplace",
    roles: ["student", "trainer", "internal_assessor", "programme_coordinator"],
  },
  ({ employer, evidenceDate, qualificationId }) => {
    const reasons: string[] = [];
    const t = Date.parse(evidenceDate);
    if (!employer.approved) reasons.push("the employer is not approved");
    if (employer.approved && !employer.approvalRef?.trim())
      reasons.push("the approval has no reference");
    if (employer.approvedFrom && t < Date.parse(employer.approvedFrom))
      reasons.push("the work was done before the employer was approved");
    if (employer.approvedTo && t > Date.parse(employer.approvedTo))
      reasons.push("the work was done after the approval ended");
    if (employer.suspendedOn && t >= Date.parse(employer.suspendedOn))
      reasons.push("the employer was suspended on that date");
    if (!employer.scopeQualificationIds.includes(qualificationId))
      reasons.push("the employer is not approved for this qualification");
    return { linkable: reasons.length === 0, reasons };
  },
);
