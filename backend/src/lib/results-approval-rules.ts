// A21 (QA011) — pure rules for the grade-approval chain: who may take the next step, so the same person cannot be every check.
// Stages: SUBMITTED -> EXAMINER_1 -> EXAMINER_2 -> PUBLISHED (QA sign-off). No prisma or express imports.

export type ChainView = {
  currentStage: string;
  submittedBy: string | null;
  examiner1Id: string | null;
  examiner2Id: string | null;
  rejectionReason: string | null;
  isApproved: boolean;
};

/** Why this user cannot approve the chain's next step (null = allowed). Rejecting is not covered here: any reviewer may send work back. */
export function advanceProblem(
  chain: ChainView,
  actor: { id: string; role: string },
): string | null {
  switch (chain.currentStage) {
    case "PUBLISHED":
      return "Results are already published.";
    case "SUBMITTED":
      if (chain.rejectionReason && !chain.isApproved)
        return "These results were sent back to the trainer. They must be fixed and resubmitted first.";
      if (chain.submittedBy === actor.id)
        return "The trainer who submitted results can't also act as their first examiner.";
      return null;
    case "EXAMINER_1":
      if (chain.examiner1Id === actor.id) return "The first examiner can't also be the second.";
      if (chain.submittedBy === actor.id)
        return "The trainer who submitted results can't also act as their second examiner.";
      return null;
    case "EXAMINER_2":
      if (actor.role !== "QA_OFFICER" && actor.role !== "SUPER_ADMIN")
        return "Only a QA officer can give the final sign-off.";
      // a super admin may close the chain in a small institution; any other signer must be a different person from both examiners
      if (
        actor.role !== "SUPER_ADMIN" &&
        (chain.examiner1Id === actor.id || chain.examiner2Id === actor.id)
      )
        return "The final sign-off must come from someone who was not an examiner on these results.";
      if (chain.submittedBy === actor.id)
        return "The trainer who submitted results can't give the final sign-off.";
      return null;
    default:
      return "This chain is not in a state that can be advanced.";
  }
}

export const NEXT_STAGE: Record<string, string> = {
  SUBMITTED: "EXAMINER_1",
  EXAMINER_1: "EXAMINER_2",
  EXAMINER_2: "PUBLISHED",
};
