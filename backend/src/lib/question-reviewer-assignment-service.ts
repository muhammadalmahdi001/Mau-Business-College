// A33 QBN010 — question reviewer assignment: name up to three reviewers per question (never the author); each decides approved / changes requested / declined; a due date nudges them.
import { prisma } from "./prisma.js";
import { reviewDecisionProblem, reviewerAssignProblem } from "./a33-qbn-rules.js";
import { audit, fail, notify, questionOf } from "./a33-kit.js";

export async function assignReviewer(
  questionId: string,
  reviewerId: string,
  dueAt: Date | null,
  actorId: string,
) {
  const q = await questionOf(questionId);
  const u = await prisma.user.findUnique({ where: { id: reviewerId }, select: { role: true } });
  if (!u) return fail(404, "Reviewer not found.");
  const open = await prisma.questionReviewAssignment.count({
    where: { questionId, status: "pending" },
  });
  const bad = reviewerAssignProblem({
    reviewerId,
    authorId: q.createdById,
    reviewerRole: u.role,
    openForQuestion: open,
  });
  if (bad) fail(409, bad);
  if (
    await prisma.questionReviewAssignment.findFirst({
      where: { questionId, reviewerId, status: "pending" },
      select: { id: true },
    })
  )
    fail(409, "That reviewer already has this question.");
  const row = await prisma.questionReviewAssignment.create({
    data: { questionId, reviewerId, assignedById: actorId, dueAt },
  });
  await notify(reviewerId, "Question to review", q.prompt.slice(0, 120));
  await audit(actorId, "QUESTION_REVIEWER_ASSIGNED", "QuestionReviewAssignment", row.id);
  return row;
}
export async function decideReview(
  id: string,
  outcome: string,
  note: string | null,
  actorId: string,
) {
  const a = await prisma.questionReviewAssignment.findUnique({ where: { id } });
  if (!a) return fail(404, "Assignment not found.");
  const bad = reviewDecisionProblem(a, actorId, outcome, note);
  if (bad) fail(409, bad);
  const q = await questionOf(a.questionId);
  if (q.createdById)
    await notify(
      q.createdById,
      `Question review: ${outcome.replace("_", " ")}`,
      note?.trim() || q.prompt.slice(0, 100),
    );
  await audit(actorId, "QUESTION_REVIEW_DECIDED", "QuestionReviewAssignment", id, { outcome });
  return prisma.questionReviewAssignment.update({
    where: { id },
    data: { status: outcome, note: note?.trim() || null, decidedAt: new Date() },
  });
}
export const myReviewQueue = (reviewerId: string) =>
  prisma.questionReviewAssignment.findMany({
    where: { reviewerId, status: "pending" },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
export const reviewsForQuestion = (questionId: string) =>
  prisma.questionReviewAssignment.findMany({
    where: { questionId },
    orderBy: { createdAt: "desc" },
  });
