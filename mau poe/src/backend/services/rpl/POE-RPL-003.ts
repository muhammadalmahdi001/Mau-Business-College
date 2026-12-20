import { defineService } from "../../core/service";
import { Problems, words } from "../../core/validate";
export default defineService<
  {
    declaration: {
      candidateId: string;
      units: Array<{ unitCode: string; claim: string; yearsExperience: number }>;
      truthStatement: boolean;
      understandsVerification: boolean;
      declaredOn: string;
    };
    eligibleUnitCodes: string[];
  },
  { valid: boolean; problems: string[]; claimedUnits: string[] }
>(
  {
    code: "POE-RPL-003",
    name: "Capture the candidate's declaration of prior learning",
    roles: ["student", "rpl_assessor"],
  },
  ({ declaration: d, eligibleUnitCodes }) => {
    const p = new Problems();
    p.check(d.truthStatement, "truth declaration required");
    p.check(d.understandsVerification, "candidate must acknowledge that claims will be verified");
    p.check(d.units.length > 0, "claim at least one unit");
    const seen = new Set<string>();
    for (const u of d.units) {
      p.check(eligibleUnitCodes.includes(u.unitCode), `${u.unitCode}: not eligible for RPL`);
      p.check(!seen.has(u.unitCode), `${u.unitCode}: claimed twice`);
      seen.add(u.unitCode);
      p.check(words(u.claim) >= 20, `${u.unitCode}: describe prior learning in at least 20 words`);
      p.check(
        u.yearsExperience >= 0 && u.yearsExperience <= 60,
        `${u.unitCode}: years of experience implausible`,
      );
    }
    return { valid: p.ok, problems: p.list, claimedUnits: d.units.map((u) => u.unitCode) };
  },
);
