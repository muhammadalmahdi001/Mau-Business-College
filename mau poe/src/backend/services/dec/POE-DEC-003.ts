import { defineService } from "../../core/service";

export interface SchemeAuthorisation {
  outcomeValue: string;
  authorisedBy: string;
  authorisationRef: string;
  requiresGradingCriteria: boolean;
  validFrom: string;
  validTo?: string;
}
export interface OtherOutcomeOutput {
  permitted: boolean;
  reasons: string[];
  authorisationRef: string | null;
}

/** Allows an outcome beyond competent/not-yet-competent only where the scheme explicitly authorises it, in force, and with grading criteria evidenced. */
export default defineService<
  {
    outcomeValue: string;
    baseOutcomeValues: string[];
    authorisations: SchemeAuthorisation[];
    gradingCriteriaEvidenced: boolean;
    asOf: string;
  },
  OtherOutcomeOutput
>(
  {
    code: "POE-DEC-003",
    name: "Support other outcomes only where authorised by the applicable scheme",
    roles: ["internal_assessor", "internal_verifier", "qa_officer", "programme_coordinator"],
  },
  ({ outcomeValue, baseOutcomeValues, authorisations, gradingCriteriaEvidenced, asOf }) => {
    if (baseOutcomeValues.includes(outcomeValue))
      return { permitted: true, reasons: [], authorisationRef: null };
    const a = authorisations.find((x) => x.outcomeValue === outcomeValue);
    if (!a)
      return {
        permitted: false,
        reasons: [`'${outcomeValue}' is not authorised by the scheme`],
        authorisationRef: null,
      };
    const reasons: string[] = [];
    if (Date.parse(asOf) < Date.parse(a.validFrom))
      reasons.push("authorisation is not yet in force");
    if (a.validTo && Date.parse(asOf) > Date.parse(a.validTo))
      reasons.push("authorisation has expired");
    if (!a.authorisationRef.trim()) reasons.push("authorisation has no reference");
    if (a.requiresGradingCriteria && !gradingCriteriaEvidenced)
      reasons.push("grading criteria for this outcome are not evidenced");
    return { permitted: reasons.length === 0, reasons, authorisationRef: a.authorisationRef };
  },
);
