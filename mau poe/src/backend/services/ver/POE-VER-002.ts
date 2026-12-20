import { defineService, ensure } from "../../core/service";
import { isoOk } from "../../core/validate";

export interface VerifierQualification {
  code: string;
  level: number;
  issuedOn: string;
  expiresOn?: string;
}
export interface VerifierProfile {
  id: string;
  active: boolean;
  qualifications: VerifierQualification[];
  qualificationIdsInScope: string[];
  employerIds: string[];
}
export interface VerifierEligibilityOutput {
  eligible: boolean;
  reasons: string[];
  expiringWithinDays: Array<{ code: string; days: number }>;
}

/** Checks a verifier is active, in scope, holds the required current qualifications and is independent of the assessor's employer. */
export default defineService<
  {
    verifier: VerifierProfile;
    requirement: { qualificationId: string; minLevel: number; requiredCodes: string[] };
    assessorEmployerIds?: string[];
    asOf: string;
    warnWithinDays?: number;
  },
  VerifierEligibilityOutput
>(
  {
    code: "POE-VER-002",
    name: "Verify verifier permissions and qualifications where required",
    roles: ["qa_officer", "programme_coordinator", "centre_manager", "institution_admin"],
  },
  ({ verifier, requirement, assessorEmployerIds = [], asOf, warnWithinDays = 60 }) => {
    ensure(isoOk(asOf), "asOf must be a valid date");
    const reasons: string[] = [];
    const now = Date.parse(asOf);
    if (!verifier.active) reasons.push("verifier account is not active");
    if (!verifier.qualificationIdsInScope.includes(requirement.qualificationId))
      reasons.push("verifier is not approved for this qualification");
    const current = verifier.qualifications.filter(
      (q) => Date.parse(q.issuedOn) <= now && (!q.expiresOn || Date.parse(q.expiresOn) >= now),
    );
    for (const code of requirement.requiredCodes)
      if (!current.some((q) => q.code === code)) reasons.push(`no current '${code}' qualification`);
    if (requirement.minLevel > 0 && !current.some((q) => q.level >= requirement.minLevel))
      reasons.push(`no current qualification at level ${requirement.minLevel} or above`);
    if (verifier.employerIds.some((e) => assessorEmployerIds.includes(e)))
      reasons.push(
        "verifier shares an employer with the assessor, so independence cannot be shown",
      );
    const expiringWithinDays = current
      .filter((q) => q.expiresOn && (Date.parse(q.expiresOn) - now) / 86400000 <= warnWithinDays)
      .map((q) => ({
        code: q.code,
        days: Math.round((Date.parse(q.expiresOn!) - now) / 86400000),
      }));
    return { eligible: reasons.length === 0, reasons, expiringWithinDays };
  },
);
