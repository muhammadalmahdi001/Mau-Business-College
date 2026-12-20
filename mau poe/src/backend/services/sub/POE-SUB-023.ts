import { defineService, ensure } from "../../core/service";

export interface FinalReviewInput {
  blockers: Array<{ id: string; description: string }>;
  waivers: Array<{ blockerId: string; reason: string; approvedBy: string }>;
  reviewerId: string;
  learnerId: string;
  checklistConfirmed: boolean;
}
export interface FinalReviewOutput {
  cleared: boolean;
  unresolved: string[];
  waived: string[];
  problems: string[];
  record: { reviewerId: string; at: string; decision: "cleared_for_submission" | "not_cleared" };
}

/** Final readiness sign-off by a coordinator: every blocker must be fixed or waived with a reason by someone other than the reviewer. */
export default defineService<FinalReviewInput, FinalReviewOutput>(
  {
    code: "POE-SUB-023",
    name: "Support final readiness review",
    roles: ["programme_coordinator", "internal_assessor", "qa_officer"],
  },
  ({ blockers, waivers, reviewerId, learnerId, checklistConfirmed }, ctx) => {
    ensure(ctx.actor.id === reviewerId, "the review is recorded by the reviewer");
    ensure(reviewerId !== learnerId, "a learner cannot review their own portfolio");
    const problems: string[] = [];
    const waived: string[] = [];
    for (const w of waivers) {
      if (!blockers.some((b) => b.id === w.blockerId)) {
        problems.push(`waiver for unknown blocker ${w.blockerId}`);
        continue;
      }
      if (w.reason.trim().length < 20)
        problems.push(`${w.blockerId}: waiver reason needs 20+ characters`);
      else if (w.approvedBy === reviewerId)
        problems.push(`${w.blockerId}: the reviewer cannot approve their own waiver`);
      else waived.push(w.blockerId);
    }
    const unresolved = blockers.filter((b) => !waived.includes(b.id)).map((b) => b.id);
    if (!checklistConfirmed) problems.push("the readiness checklist has not been confirmed");
    const cleared = unresolved.length === 0 && problems.length === 0;
    return {
      cleared,
      unresolved,
      waived,
      problems,
      record: {
        reviewerId,
        at: ctx.now().toISOString(),
        decision: cleared ? "cleared_for_submission" : "not_cleared",
      },
    };
  },
);
