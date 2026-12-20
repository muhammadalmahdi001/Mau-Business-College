import { defineService } from "../../core/service";
import type { Role } from "../../core/types";

export interface ConfidentialEvidence {
  id: string;
  classification: "public" | "internal" | "employer_confidential";
  employerConsentRef?: string;
  redactionApplied: boolean;
  containsPersonalData: boolean;
  containsCommercialTerms: boolean;
}
export interface ConfidentialOutput {
  permitted: boolean;
  problems: string[];
  viewerRoles: Role[];
  exportAllowed: boolean;
  requiresRedactionForExport: boolean;
}

/** Applies employer confidentiality: confidential items need written consent, personal or commercial content must be redacted before export, and viewing is limited to named roles. */
export default defineService<
  { evidence: ConfidentialEvidence; viewerRolesAllowedByEmployer: Role[] },
  ConfidentialOutput
>(
  {
    code: "POE-WORK-012",
    name: "Support confidential employer evidence",
    roles: [
      "internal_assessor",
      "internal_verifier",
      "qa_officer",
      "programme_coordinator",
      "registrar",
    ],
  },
  ({ evidence: e, viewerRolesAllowedByEmployer }) => {
    const problems: string[] = [];
    const confidential = e.classification === "employer_confidential";
    if (confidential && !e.employerConsentRef?.trim())
      problems.push(
        "confidential employer material needs a written consent reference before it is stored in a portfolio",
      );
    if (confidential && viewerRolesAllowedByEmployer.length === 0)
      problems.push("the employer has not named who may view it");
    const sensitive = e.containsPersonalData || e.containsCommercialTerms;
    if (sensitive && !e.redactionApplied && e.classification !== "internal" && confidential)
      problems.push("personal or commercial details are present and not redacted");
    const requiresRedactionForExport = sensitive && !e.redactionApplied;
    return {
      permitted: problems.length === 0,
      problems,
      viewerRoles: confidential ? viewerRolesAllowedByEmployer : [],
      exportAllowed: !requiresRedactionForExport && (!confidential || !!e.employerConsentRef),
      requiresRedactionForExport,
    };
  },
);
