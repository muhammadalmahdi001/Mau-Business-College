import { defineService } from "../../core/service";

export interface RplPolicy {
  policyRef: string;
  version: string;
  effectiveFrom: string;
  pathways: Array<{
    pathway: "portfolio" | "challenge_test" | "hybrid";
    minExperienceMonths: number;
    maxUnitsPct: number;
    qualificationIds: string[];
  }>;
}
export interface RplPathwayOutput {
  eligible: boolean;
  reasons: string[];
  policyRef: string;
  maxUnitsAllowed: number;
}

/** Checks a learner's chosen RPL pathway against the policy in force: pathway offered for the qualification, enough experience, and a cap on units that may be credited. */
export default defineService<
  {
    policy: RplPolicy;
    pathway: "portfolio" | "challenge_test" | "hybrid";
    qualificationId: string;
    totalUnits: number;
    unitsRequested: number;
    experienceMonths: number;
    asOf: string;
  },
  RplPathwayOutput
>(
  {
    code: "POE-RPL-002",
    name: "Record the applicable RPL pathway and policy",
    roles: ["rpl_assessor", "programme_coordinator", "registrar", "student"],
  },
  ({ policy, pathway, qualificationId, totalUnits, unitsRequested, experienceMonths, asOf }) => {
    const reasons: string[] = [];
    const p = policy.pathways.find(
      (x) => x.pathway === pathway && x.qualificationIds.includes(qualificationId),
    );
    if (Date.parse(asOf) < Date.parse(policy.effectiveFrom))
      reasons.push("the RPL policy is not yet in force");
    if (!p) {
      reasons.push(
        `the ${pathway.replace("_", " ")} pathway is not offered for this qualification`,
      );
      return {
        eligible: false,
        reasons,
        policyRef: `${policy.policyRef}@${policy.version}`,
        maxUnitsAllowed: 0,
      };
    }
    if (experienceMonths < p.minExperienceMonths)
      reasons.push(
        `${experienceMonths} months of experience; this pathway needs ${p.minExperienceMonths}`,
      );
    const maxUnitsAllowed = Math.floor((totalUnits * p.maxUnitsPct) / 100);
    if (unitsRequested > maxUnitsAllowed)
      reasons.push(
        `${unitsRequested} units requested; policy allows at most ${maxUnitsAllowed} (${p.maxUnitsPct}% of ${totalUnits})`,
      );
    return {
      eligible: reasons.length === 0,
      reasons,
      policyRef: `${policy.policyRef}@${policy.version}`,
      maxUnitsAllowed,
    };
  },
);
