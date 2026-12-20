import { defineService, ensure } from "../../core/service";
const ALLOW: Record<string, string[]> = {
  learner_copy: [
    "officialNames",
    "registrationNo",
    "candidateNo",
    "qualificationId",
    "photoRef",
    "centreId",
  ],
  verifier: ["registrationNo", "candidateNo", "qualificationId", "centreId"],
  external: ["candidateNo", "qualificationId", "centreId"],
};
export default defineService<
  { record: Record<string, string>; purpose: "learner_copy" | "verifier" | "external" },
  { record: Record<string, string>; removed: string[] }
>(
  {
    code: "POE-ID-015",
    name: "Minimise personal information in exported portfolio copies",
    roles: "any",
  },
  ({ record, purpose }) => {
    const allow = ALLOW[purpose];
    ensure(!!allow, "unknown export purpose");
    const out: Record<string, string> = {};
    const removed: string[] = [];
    for (const [k, v] of Object.entries(record)) allow.includes(k) ? (out[k] = v) : removed.push(k);
    return { record: out, removed };
  },
);
