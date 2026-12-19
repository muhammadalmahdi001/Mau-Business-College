// A34 QUIZ038 — attempt review policies: whether a learner may see the score, the correct answers and written feedback of an attempt, and when.
import { prisma } from "./prisma.js";
import { feedbackVisible, validateReviewPolicy, type ReviewPolicy } from "./a34-quiz-rules.js";
import { quizClosesAt } from "./quiz-engine.js";
import { audit, fail, teachingAssessment } from "./a34-kit.js";

type Actor = { id: string; role: string };
const toPolicy = (r: {
  showAnswers: string;
  showScore: boolean;
  showFeedback: boolean;
  releaseAt: Date | null;
}): ReviewPolicy => ({
  showAnswers: r.showAnswers as ReviewPolicy["showAnswers"],
  showScore: r.showScore,
  showFeedback: r.showFeedback,
  releaseAt: r.releaseAt,
});
export async function getReviewPolicy(assessmentId: string) {
  const r = await prisma.quizReviewPolicy.findUnique({ where: { assessmentId } });
  return r ? toPolicy(r) : null;
}
export async function setReviewPolicy(
  assessmentId: string,
  input: { showAnswers?: string; showScore?: boolean; showFeedback?: boolean },
  actor: Actor,
) {
  const a = await teachingAssessment(actor, assessmentId);
  const cur = await prisma.quizReviewPolicy.findUnique({ where: { assessmentId } });
  const next = {
    showAnswers: input.showAnswers ?? cur?.showAnswers ?? "after_attempt",
    showScore: input.showScore ?? cur?.showScore ?? true,
    showFeedback: input.showFeedback ?? cur?.showFeedback ?? true,
  };
  const bad = validateReviewPolicy({ ...next, releaseAt: cur?.releaseAt ?? null }, quizClosesAt(a));
  if (bad) fail(400, bad);
  const row = await prisma.quizReviewPolicy.upsert({
    where: { assessmentId },
    create: { assessmentId, ...next, updatedById: actor.id },
    update: { ...next, updatedById: actor.id, updatedAt: new Date() },
  });
  await audit(actor.id, "QUIZ_REVIEW_POLICY_SET", "Assessment", assessmentId, next);
  return row;
}
export async function clearReviewPolicy(assessmentId: string, actor: Actor) {
  await teachingAssessment(actor, assessmentId);
  await prisma.quizReviewPolicy.deleteMany({ where: { assessmentId } });
  await audit(actor.id, "QUIZ_REVIEW_POLICY_CLEARED", "Assessment", assessmentId);
  return { cleared: true };
}
/** What THIS learner may see now. No policy = the quiz's older visibility settings alone decide (nothing changes for existing quizzes). */
export async function reviewVisibility(
  a: Parameters<typeof quizClosesAt>[0] & { id: string },
  now = new Date(),
) {
  return feedbackVisible(await getReviewPolicy(a.id), now, { closesAt: quizClosesAt(a) });
}
/** Student-facing: the same answer the review/submit endpoints apply, so a learner can see why something is hidden. */
export async function myReviewRules(assessmentId: string) {
  const a = await prisma.assessment.findUnique({ where: { id: assessmentId } });
  if (!a || a.isDraft) return fail(404, "Quiz not found.");
  const vis = await reviewVisibility(a);
  return { ...vis, policyConfigured: !!(await getReviewPolicy(a.id)) };
}
