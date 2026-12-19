// A34 QUIZ044 — feedback timing: hold back answers and written feedback until a release moment (and optionally until the quiz closes). Shares the QuizReviewPolicy row with QUIZ038.
import { prisma } from "./prisma.js";
import { feedbackVisible, validateReviewPolicy } from "./a34-quiz-rules.js";
import { quizClosesAt } from "./quiz-engine.js";
import { audit, fail, notify, teachingAssessment } from "./a34-kit.js";
import { announceFeedbackAvailable } from "./feedback-availability-alert-service.js";
import { getReviewPolicy } from "./attempt-review-policy-service.js";

type Actor = { id: string; role: string };
export async function setFeedbackRelease(
  assessmentId: string,
  releaseAt: Date | null,
  actor: Actor,
) {
  const a = await teachingAssessment(actor, assessmentId);
  const cur = await prisma.quizReviewPolicy.findUnique({ where: { assessmentId } });
  const bad = validateReviewPolicy(
    {
      showAnswers: cur?.showAnswers ?? "after_attempt",
      showScore: cur?.showScore ?? true,
      releaseAt,
    },
    quizClosesAt(a),
  );
  if (bad) fail(400, bad);
  const row = await prisma.quizReviewPolicy.upsert({
    where: { assessmentId },
    create: { assessmentId, releaseAt, updatedById: actor.id },
    update: { releaseAt, updatedById: actor.id, updatedAt: new Date() },
  });
  await audit(actor.id, "QUIZ_FEEDBACK_RELEASE_SET", "Assessment", assessmentId, { releaseAt });
  return row;
}
/** Releases feedback now and tells the learners who sat the quiz. */
export async function releaseFeedbackNow(assessmentId: string, actor: Actor) {
  const a = await teachingAssessment(actor, assessmentId);
  await prisma.quizReviewPolicy.upsert({
    where: { assessmentId },
    create: { assessmentId, releaseAt: new Date(), updatedById: actor.id },
    update: { releaseAt: new Date(), updatedById: actor.id, updatedAt: new Date() },
  });
  const sat = [
    ...new Set(
      (
        await prisma.submission.findMany({
          where: { assessmentId },
          select: { studentUserId: true },
          take: 5000,
        })
      ).map((s) => s.studentUserId),
    ),
  ];
  await announceFeedbackAvailable(assessmentId, a.title, sat); // A35 COM015: language, email, once
  await audit(actor.id, "QUIZ_FEEDBACK_RELEASED", "Assessment", assessmentId, {
    notified: sat.length,
  });
  return { released: true, notified: sat.length };
}
/** Pure-rule preview for the author: what a learner would see at a given moment. */
export async function previewFeedbackAt(assessmentId: string, at: Date, actor: Actor) {
  const a = await teachingAssessment(actor, assessmentId);
  return {
    at,
    ...feedbackVisible(await getReviewPolicy(assessmentId), at, { closesAt: quizClosesAt(a) }),
  };
}
