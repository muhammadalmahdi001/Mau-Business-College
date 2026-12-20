import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    priorDecisions: Array<{ outcome: string; status: string; decidedAt: string }>;
    maxAttempts: number;
    reason: string;
    remediationEvidenceIds: string[];
    competentValues?: string[];
  },
  { allowed: boolean; attemptNo: number; reasons: string[] }
>(
  {
    code: "POE-DEC-009",
    name: "Support authorised reassessment decisions",
    roles: ["programme_coordinator", "internal_assessor", "internal_verifier"],
  },
  ({
    priorDecisions,
    maxAttempts,
    reason,
    remediationEvidenceIds,
    competentValues = ["competent"],
  }) => {
    const finals = priorDecisions.filter((d) => d.status !== "recommended");
    const reasons: string[] = [];
    if (finals.some((d) => competentValues.includes(d.outcome)))
      reasons.push("unit already competent");
    if (finals.length >= maxAttempts) reasons.push("maximum attempts reached");
    if (reason.trim().length < 15) reasons.push("documented reason required");
    if (!remediationEvidenceIds.length) reasons.push("remediation evidence required");
    return { allowed: !reasons.length, attemptNo: finals.length + 1, reasons };
  },
);
