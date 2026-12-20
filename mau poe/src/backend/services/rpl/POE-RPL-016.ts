import { defineService } from "../../core/service";
export default defineService<
  {
    rules: {
      minWorkExperienceMonths?: number;
      minAgeYears?: number;
      allowedQualificationIds?: string[];
      requiresIdentityVerification?: boolean;
      excludedUnitCodes?: string[];
    };
    candidate: { workExperienceMonths: number; ageYears?: number; identityVerified: boolean };
    target: { qualificationId: string; unitCodes: string[] };
    policyRef: string;
  },
  { eligible: boolean; reasons: string[]; eligibleUnitCodes: string[]; policyRef: string }
>(
  {
    code: "POE-RPL-016",
    name: "Enforce applicable assessment-body eligibility rules",
    roles: ["rpl_assessor", "programme_coordinator", "registrar"],
    covers: ["POE-RPL-002"],
  },
  ({ rules, candidate: c, target, policyRef }) => {
    const r: string[] = [];
    if (
      rules.minWorkExperienceMonths !== undefined &&
      c.workExperienceMonths < rules.minWorkExperienceMonths
    )
      r.push(
        `needs ${rules.minWorkExperienceMonths} months experience, has ${c.workExperienceMonths}`,
      );
    if (rules.minAgeYears !== undefined && (c.ageYears ?? 0) < rules.minAgeYears)
      r.push(`minimum age ${rules.minAgeYears}`);
    if (
      rules.allowedQualificationIds &&
      !rules.allowedQualificationIds.includes(target.qualificationId)
    )
      r.push("RPL not permitted for this qualification");
    if (rules.requiresIdentityVerification && !c.identityVerified)
      r.push("identity verification outstanding");
    const ex = new Set(rules.excludedUnitCodes ?? []);
    return {
      eligible: !r.length,
      reasons: r,
      eligibleUnitCodes: target.unitCodes.filter((u) => !ex.has(u)),
      policyRef,
    };
  },
);
