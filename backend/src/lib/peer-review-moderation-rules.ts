// A30 COL024 — pure rules for editing, reporting and moderating peer reviews.
export const EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;

export function editProblem(
  r: { reviewerUserId: string; createdAt: Date; hidden: boolean; flaggedAt: Date | null },
  actorId: string,
  comment: string,
  now = new Date(),
): string | null {
  if (r.reviewerUserId !== actorId) return "You can only edit a review you wrote.";
  if (r.hidden) return "A moderator has hidden this review, so it can no longer be edited.";
  if (r.flaggedAt) return "This review has been reported and is awaiting moderation.";
  if (now.getTime() - r.createdAt.getTime() > EDIT_WINDOW_MS)
    return "Reviews can only be edited within 24 hours of writing them.";
  if (comment.trim().length < 3) return "Leave a comment of at least 3 characters.";
  return null;
}

export function flagProblem(
  r: { authorUserId: string | null; hidden: boolean; flaggedAt: Date | null },
  actorId: string,
  reason: string,
): string | null {
  if (r.authorUserId !== actorId)
    return "Only the author of the reviewed work can report a review.";
  if (r.hidden) return "This review is already hidden.";
  if (r.flaggedAt) return "This review has already been reported.";
  if (reason.trim().length < 10)
    return "Say what is wrong with the review (at least 10 characters).";
  return null;
}

export function moderationProblem(r: { flaggedAt: Date | null }, note: string): string | null {
  if (!r.flaggedAt) return "Only reported reviews are moderated.";
  if (note.trim().length < 5) return "Write a short note explaining the decision.";
  return null;
}
