// A35 FDB007 — assessment feedback surveys: after a learner submits an assessment they are offered a short form (matched the teaching? clear instructions? timing?). exams.ts adds it to the submit response as `survey`.
import { prisma } from "./prisma.js";
import {
  ensureSurvey,
  hasAnswered,
  questionsOf,
  submitResponse,
  summaryOf,
  type Actor,
} from "./survey-core.js";
import { fail, teachingAssessment } from "./a35-kit.js";

/** Never throws: a survey problem must not break an exam submission. */
export async function surveyAfterSubmit(assessmentId: string, userId: string) {
  try {
    const a = await prisma.assessment.findUnique({
      where: { id: assessmentId },
      select: { id: true, title: true, courseId: true },
    });
    if (!a) return null;
    const s = await ensureSurvey(
      "assessment",
      { targetType: "assessment", targetId: a.id, courseId: a.courseId },
      userId,
      {
        title: `Feedback: ${a.title}`,
        anonymous: true,
        confidentiality: "comments_to_owner",
        minResponses: 5,
      },
    );
    if (await hasAnswered(s, userId)) return null;
    return {
      surveyId: s.id,
      title: s.title,
      anonymous: true,
      questions: await questionsOf(s.id),
      optional: true,
    };
  } catch (e) {
    console.error("[assessment-survey]", e);
    return null;
  }
}
/** Only someone who actually sat the assessment can answer its survey. */
export async function submitAssessmentSurvey(
  assessmentId: string,
  userId: string,
  answers: { questionId: string; value: unknown }[],
) {
  if (
    !(await prisma.submission.findFirst({
      where: { assessmentId, studentUserId: userId },
      select: { id: true },
    }))
  )
    fail(403, "You can give feedback on an assessment after you have sat it.");
  const s = await surveyAfterSubmit(assessmentId, userId);
  if (!s) fail(409, "You've already answered this survey.");
  return submitResponse(s!.surveyId, userId, answers);
}
export async function assessmentSurveySummary(assessmentId: string, actor: Actor) {
  const a = await teachingAssessment(actor, assessmentId);
  const s = await prisma.survey.findFirst({
    where: {
      kind: "assessment",
      targetType: "assessment",
      targetId: assessmentId,
      isTemplate: false,
    },
  });
  if (!s)
    return {
      assessment: a.title,
      responses: 0,
      questions: [],
      note: "No learner feedback on this assessment yet.",
    };
  return { assessment: a.title, ...(await summaryOf(s.id, actor)) };
}
