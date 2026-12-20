import { defineService } from "../../core/service";

export interface BodyProfile {
  bodyCode: string;
  name: string;
  outcomeVocabularyRef: string;
  requiredDeclarationKeys: string[];
  reportTemplateKeys: string[];
  sampling: { standardPct: number; newAssessorPct: number; minPerAssessor: number };
  retentionYears: number;
  contactEmail: string;
  appealWindowDays: number;
}
export interface BodyProfileOutput {
  valid: boolean;
  problems: string[];
  warnings: string[];
}

/** Validates an assessment-body profile (outcome vocabulary, declarations, report templates, sampling rates, retention, appeals) before it can be activated. */
export default defineService<
  {
    profile: BodyProfile;
    knownVocabularyRefs: string[];
    knownDeclarationKeys: string[];
    knownTemplateKeys: string[];
    existingBodyCodes: string[];
    creating: boolean;
  },
  BodyProfileOutput
>(
  {
    code: "POE-ADM-002",
    name: "Configure assessment-body profiles",
    roles: ["institution_admin", "system_admin", "qa_officer"],
  },
  ({
    profile: p,
    knownVocabularyRefs,
    knownDeclarationKeys,
    knownTemplateKeys,
    existingBodyCodes,
    creating,
  }) => {
    const problems: string[] = [];
    const warnings: string[] = [];
    if (!/^[A-Z][A-Z0-9_-]{1,19}$/.test(p.bodyCode))
      problems.push("body code must be 2 to 20 capital letters, digits, - or _");
    if (creating && existingBodyCodes.includes(p.bodyCode))
      problems.push(`body code ${p.bodyCode} already exists`);
    if (p.name.trim().length < 3) problems.push("name is too short");
    if (!knownVocabularyRefs.includes(p.outcomeVocabularyRef))
      problems.push(`outcome vocabulary '${p.outcomeVocabularyRef}' is not defined`);
    p.requiredDeclarationKeys
      .filter((k) => !knownDeclarationKeys.includes(k))
      .forEach((k) => problems.push(`declaration '${k}' is not defined`));
    p.reportTemplateKeys
      .filter((k) => !knownTemplateKeys.includes(k))
      .forEach((k) => problems.push(`report template '${k}' is not defined`));
    const s = p.sampling;
    if (s.standardPct < 0 || s.standardPct > 100 || s.newAssessorPct < 0 || s.newAssessorPct > 100)
      problems.push("sampling percentages must be between 0 and 100");
    if (s.newAssessorPct < s.standardPct)
      problems.push("the new-assessor sampling rate cannot be lower than the standard rate");
    if (s.minPerAssessor < 1) problems.push("at least one portfolio per assessor must be sampled");
    if (!Number.isInteger(p.retentionYears) || p.retentionYears < 1 || p.retentionYears > 50)
      problems.push("retention must be 1 to 50 whole years");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.contactEmail))
      problems.push("contact email is invalid");
    if (p.appealWindowDays < 1 || p.appealWindowDays > 180)
      problems.push("appeal window must be 1 to 180 days");
    if (p.requiredDeclarationKeys.length === 0)
      warnings.push("no declarations are required by this body");
    if (p.retentionYears < 5)
      warnings.push(
        "retention under five years is unusual for assessment records; confirm with the body's requirements",
      );
    return { valid: problems.length === 0, problems, warnings };
  },
);
