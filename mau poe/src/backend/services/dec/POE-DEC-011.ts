import { defineService, ensure } from "../../core/service";

export interface CorrectionInput {
  original: {
    decisionId: string;
    outcome: string;
    decidedBy: string;
    decidedAt: string;
    status: "final" | "corrected";
  };
  correction: {
    newOutcome: string;
    reasonCategory: "clerical_error" | "new_evidence" | "procedural_error" | "appeal_outcome";
    reason: string;
    requestedBy: string;
    approvedBy?: string;
    supportingRefs: string[];
  };
  windowDays: number;
  asOf: string;
  validOutcomes: string[];
}
export interface CorrectionOutput {
  permitted: boolean;
  problems: string[];
  record: {
    supersedes: string;
    from: string;
    to: string;
    originalPreserved: true;
    reasonCategory: string;
    requestedBy: string;
    approvedBy: string;
    at: string;
  } | null;
}

/** Controls correction of a final decision: within the window (appeal outcomes excepted), reasoned, evidenced and approved by someone other than the requester; the original is always kept. */
export default defineService<CorrectionInput, CorrectionOutput>(
  {
    code: "POE-DEC-011",
    name: "Support controlled decision corrections",
    roles: ["internal_verifier", "qa_officer", "programme_coordinator", "institution_admin"],
  },
  ({ original, correction, windowDays, asOf, validOutcomes }, ctx) => {
    ensure(
      ctx.actor.id === (correction.approvedBy ?? correction.requestedBy),
      "record the correction as the approver (or requester while awaiting approval)",
    );
    const problems: string[] = [];
    if (!validOutcomes.includes(correction.newOutcome))
      problems.push(`'${correction.newOutcome}' is not a valid outcome`);
    if (correction.newOutcome === original.outcome)
      problems.push("the correction does not change the outcome");
    if (correction.reason.trim().length < 30)
      problems.push("the reason needs at least 30 characters");
    const age = (Date.parse(asOf) - Date.parse(original.decidedAt)) / 86400000;
    if (correction.reasonCategory !== "appeal_outcome" && age > windowDays)
      problems.push(
        `the decision is ${Math.floor(age)} days old; corrections are allowed within ${windowDays} days`,
      );
    if (
      (correction.reasonCategory === "new_evidence" ||
        correction.reasonCategory === "appeal_outcome") &&
      correction.supportingRefs.length === 0
    )
      problems.push(`a '${correction.reasonCategory}' correction must cite supporting records`);
    if (!correction.approvedBy) problems.push("approval is required");
    else if (correction.approvedBy === correction.requestedBy)
      problems.push("the approver must be a different person from the requester");
    else if (correction.approvedBy === original.decidedBy)
      problems.push("the original decision-maker cannot approve its correction");
    if (original.status === "corrected")
      problems.push(
        "this decision has already been corrected; raise the correction against the latest version",
      );
    const ok = problems.length === 0;
    return {
      permitted: ok,
      problems,
      record: ok
        ? {
            supersedes: original.decisionId,
            from: original.outcome,
            to: correction.newOutcome,
            originalPreserved: true,
            reasonCategory: correction.reasonCategory,
            requestedBy: correction.requestedBy,
            approvedBy: correction.approvedBy!,
            at: ctx.now().toISOString(),
          }
        : null,
    };
  },
);
