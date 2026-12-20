import { defineService } from "../../core/service";
const luhn = (s: string) => {
  let sum = 0;
  let alt = false;
  for (let i = s.length - 1; i >= 0; i--) {
    let d = Number(s[i]);
    if (alt) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    alt = !alt;
  }
  return sum % 10 === 0;
};
/** Candidate-number format is CONFIGURED per assessment body (pattern + optional Luhn check); no body format is assumed. */
export default defineService<
  {
    candidateNo: string;
    config: { bodyId: string; pattern: string; checksum?: "none" | "luhn"; verified: boolean };
  },
  { valid: boolean; normalised: string; problems: string[]; configVerified: boolean }
>(
  {
    code: "POE-ID-003",
    name: "Store the relevant registration or candidate number",
    roles: ["registrar", "programme_coordinator", "centre_manager", "student"],
  },
  ({ candidateNo, config }) => {
    const n = candidateNo.trim().toUpperCase().replace(/\s+/g, "");
    const problems: string[] = [];
    if (!new RegExp(config.pattern).test(n))
      problems.push(`does not match the ${config.bodyId} configured pattern`);
    if (config.checksum === "luhn" && !(/^\d+$/.test(n) && luhn(n)))
      problems.push("checksum (Luhn) failed");
    return { valid: !problems.length, normalised: n, problems, configVerified: config.verified };
  },
);
