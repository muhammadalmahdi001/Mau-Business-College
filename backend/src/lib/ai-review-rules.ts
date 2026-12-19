// A27 AI079/AI090 — human review of AI drafts (pure). The reviewing trainer owns the decision; a decision is final.
export function applyFeedbackProblem(i: {
  role: string;
  userId: string;
  sessionTrainerId: string;
  alreadyDecided: boolean;
}): string | null {
  if (i.alreadyDecided)
    return "This AI draft has already been reviewed. Generate a new draft to change the feedback.";
  if (i.role !== "SUPER_ADMIN" && i.sessionTrainerId !== i.userId)
    return "Only the trainer who requested this AI draft can accept or reject it.";
  return null;
}
