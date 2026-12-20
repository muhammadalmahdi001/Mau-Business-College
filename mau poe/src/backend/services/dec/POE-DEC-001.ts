import { defineService } from "../../core/service";
import { isoOk } from "../../core/validate";

export interface VocabOutcome {
  value: string;
  label: string;
  competent: boolean;
  gradebookCode?: string;
  requiresRationale?: boolean;
}
export interface OutcomeVocabulary {
  bodyId: string;
  version: string;
  effectiveFrom: string;
  effectiveTo?: string;
  outcomes: VocabOutcome[];
  sourceReference?: string;
}
export interface VocabCheckOutput {
  valid: boolean;
  problems: string[];
  competentValues: string[];
  notYetValues: string[];
  inForce: boolean;
}

/** Validates a configurable assessment-body outcome vocabulary: unique values, both competent and not-yet outcomes, gradebook mapping and effective dates. */
export default defineService<
  { vocabulary: OutcomeVocabulary; asOf: string; gradebookCodes?: string[] },
  VocabCheckOutput
>(
  {
    code: "POE-DEC-001",
    name: "Support configurable assessment-body outcome vocabularies",
    roles: ["institution_admin", "qa_officer", "programme_coordinator", "system_admin"],
  },
  ({ vocabulary: v, asOf, gradebookCodes }) => {
    const problems: string[] = [];
    if (!isoOk(v.effectiveFrom) || !isoOk(asOf)) problems.push("effective date or asOf is invalid");
    if (
      v.effectiveTo &&
      isoOk(v.effectiveTo) &&
      Date.parse(v.effectiveTo) < Date.parse(v.effectiveFrom)
    )
      problems.push("effective-to is before effective-from");
    if (!v.sourceReference?.trim())
      problems.push("no source reference recorded for this vocabulary");
    const seen = new Set<string>();
    v.outcomes.forEach((o) => {
      if (seen.has(o.value)) problems.push(`outcome value '${o.value}' is used twice`);
      seen.add(o.value);
      if (!/^[a-z0-9_]{1,40}$/.test(o.value))
        problems.push(
          `outcome value '${o.value}' must be lowercase letters, digits or underscores`,
        );
      if (o.label.trim().length === 0) problems.push(`outcome '${o.value}' has no label`);
      if (gradebookCodes && o.gradebookCode && !gradebookCodes.includes(o.gradebookCode))
        problems.push(`outcome '${o.value}' maps to unknown gradebook code '${o.gradebookCode}'`);
    });
    const competentValues = v.outcomes.filter((o) => o.competent).map((o) => o.value);
    const notYetValues = v.outcomes.filter((o) => !o.competent).map((o) => o.value);
    if (!competentValues.length) problems.push("the vocabulary has no competent outcome");
    if (!notYetValues.length) problems.push("the vocabulary has no not-yet-competent outcome");
    const inForce =
      isoOk(asOf) &&
      isoOk(v.effectiveFrom) &&
      Date.parse(asOf) >= Date.parse(v.effectiveFrom) &&
      (!v.effectiveTo || Date.parse(asOf) <= Date.parse(v.effectiveTo));
    return { valid: problems.length === 0, problems, competentValues, notYetValues, inForce };
  },
);
