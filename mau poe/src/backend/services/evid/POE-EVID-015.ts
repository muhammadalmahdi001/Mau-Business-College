import { defineService, ensure } from "../../core/service";
import { hmacHex } from "../../core/hash";

export interface ScriptInput {
  script: {
    candidateNo: string;
    learnerId: string;
    paperCode: string;
    sittingDate: string;
    pagesDeclared: number;
    pagesScanned: number;
    invigilator: string;
    sealNo?: string;
    scanSha256?: string;
  };
  blindMarking: boolean;
  nameVisibleOnScan: boolean;
  codeSecret: string;
}
export interface ScriptOutput {
  valid: boolean;
  problems: string[];
  markingCode: string | null;
}

/** Captures a written assessment script: page-count integrity, invigilator, seal and a keyed marking code for blind marking. */
export default defineService<ScriptInput, ScriptOutput>(
  {
    code: "POE-EVID-015",
    name: "Capture relevant written assessment scripts",
    roles: ["trainer", "internal_assessor", "programme_coordinator", "registrar"],
  },
  ({ script, blindMarking, nameVisibleOnScan, codeSecret }) => {
    ensure(codeSecret.length >= 16, "marking-code secret must be at least 16 characters");
    const problems: string[] = [];
    if (!/^[A-Z0-9/-]{4,20}$/.test(script.candidateNo))
      problems.push("candidate number format is invalid");
    if (!/^[A-Z0-9/-]{3,20}$/.test(script.paperCode)) problems.push("paper code format is invalid");
    if (script.pagesDeclared !== script.pagesScanned)
      problems.push(
        `${script.pagesDeclared} page(s) declared at sitting but ${script.pagesScanned} scanned`,
      );
    if (!script.invigilator.trim()) problems.push("invigilator is not recorded");
    if (!script.sealNo?.trim()) problems.push("seal number is not recorded");
    if (!/^[a-f0-9]{64}$/.test(script.scanSha256 ?? ""))
      problems.push("scan hash is missing or not a SHA-256 value");
    if (blindMarking && nameVisibleOnScan)
      problems.push("blind marking is required but the learner name is visible on the scan");
    const markingCode = blindMarking
      ? "BM-" +
        hmacHex(codeSecret, `${script.candidateNo}|${script.paperCode}|${script.sittingDate}`)
          .slice(0, 10)
          .toUpperCase()
      : null;
    return { valid: problems.length === 0, problems, markingCode };
  },
);
