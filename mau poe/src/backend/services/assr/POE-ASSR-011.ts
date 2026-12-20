import { defineService, ensure } from "../../core/service";

export interface RejectionInput {
  evidence: { id: string; status: string; criticalToUnit: boolean; learnerId: string };
  reasonCode: string;
  allowedReasonCodes: string[];
  explanation: string;
  appealRightsNoticeGiven: boolean;
  secondReviewerId?: string;
  rejectedAt?: string;
}
export interface RejectionOutput {
  accepted: boolean;
  problems: string[];
  record: {
    evidenceId: string;
    reasonCode: string;
    explanation: string;
    rejectedBy: string;
    secondReviewer: string | null;
    at: string;
    learnerMayAppeal: true;
  } | null;
}

/** Records a rejection with a controlled reason code and explanation; rejecting evidence that is critical to the unit needs an independent second reviewer. */
export default defineService<RejectionInput, RejectionOutput>(
  {
    code: "POE-ASSR-011",
    name: "Support evidence rejection with documented reasons",
    roles: ["internal_assessor", "rpl_assessor"],
  },
  (i, ctx) => {
    ensure(i.evidence.learnerId !== ctx.actor.id, "an assessor cannot reject their own evidence");
    const problems: string[] = [];
    if (!["submitted", "returned"].includes(i.evidence.status))
      problems.push(`evidence with status '${i.evidence.status}' cannot be rejected`);
    if (!i.allowedReasonCodes.includes(i.reasonCode))
      problems.push(`reason code '${i.reasonCode}' is not in the approved list`);
    if (i.explanation.trim().length < 30)
      problems.push("explain the rejection in at least 30 characters");
    if (!i.appealRightsNoticeGiven)
      problems.push("the learner must be told of the right to appeal when evidence is rejected");
    if (i.evidence.criticalToUnit) {
      if (!i.secondReviewerId)
        problems.push("rejecting evidence critical to the unit needs a second reviewer");
      else if (i.secondReviewerId === ctx.actor.id)
        problems.push("the second reviewer must be a different person");
    }
    return {
      accepted: problems.length === 0,
      problems,
      record: problems.length
        ? null
        : {
            evidenceId: i.evidence.id,
            reasonCode: i.reasonCode,
            explanation: i.explanation.trim(),
            rejectedBy: ctx.actor.id,
            secondReviewer: i.secondReviewerId ?? null,
            at: ctx.now().toISOString(),
            learnerMayAppeal: true,
          },
    };
  },
);
