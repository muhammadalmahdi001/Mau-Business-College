// A35 FDB002 — lesson feedback forms: each lesson has a standing form (usefulness, clarity, comment). Only a learner enrolled in the lesson's course may answer, once, and only for a lesson they can open.
import { prisma } from "./prisma.js";
import { ensureSurvey, questionsOf, submitResponse, summaryOf, type Actor } from "./survey-core.js";
import { fail, myCourses, teachingCourse } from "./a35-kit.js";

async function lessonOf(lessonId: string) {
  const l = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: { id: true, title: true, isPublished: true, module: { select: { courseId: true } } },
  });
  if (!l || !l.module) return fail(404, "Lesson not found.");
  return { id: l.id, title: l.title, isPublished: l.isPublished, courseId: l.module.courseId };
}
/** The form a learner sees under a lesson, with whether they've already answered. */
export async function lessonForm(lessonId: string, userId: string) {
  const l = await lessonOf(lessonId);
  if (!(await myCourses(userId)).courses.some((c) => c.courseId === l.courseId))
    fail(403, "You can give feedback on lessons of courses you are enrolled in.");
  if (!l.isPublished) fail(404, "Lesson not found.");
  const s = await ensureSurvey(
    "lesson",
    { targetType: "lesson", targetId: l.id, courseId: l.courseId },
    userId,
    { title: `Feedback: ${l.title}` },
  );
  const answered = !!(await prisma.surveyResponse.findFirst({
    where: { surveyId: s.id, userId },
    select: { id: true },
  }));
  return {
    surveyId: s.id,
    lesson: { id: l.id, title: l.title },
    questions: await questionsOf(s.id),
    answered,
  };
}
export async function submitLessonFeedback(
  lessonId: string,
  userId: string,
  answers: { questionId: string; value: unknown }[],
) {
  const form = await lessonForm(lessonId, userId);
  return submitResponse(form.surveyId, userId, answers);
}
/** The trainer's and QA's view: needs the minimum number of responses before showing anything. */
export async function lessonFeedbackSummary(lessonId: string, actor: Actor) {
  const l = await lessonOf(lessonId);
  if (!["QA_OFFICER", "DEPARTMENT_HEAD", "PRINCIPAL", "SUPER_ADMIN"].includes(actor.role))
    await teachingCourse(actor, l.courseId);
  const s = await prisma.survey.findFirst({
    where: { kind: "lesson", targetType: "lesson", targetId: lessonId, isTemplate: false },
    orderBy: { createdAt: "asc" },
  });
  if (!s)
    return {
      lesson: { id: l.id, title: l.title },
      responses: 0,
      questions: [],
      note: "No feedback has been collected for this lesson yet.",
    };
  return { lesson: { id: l.id, title: l.title }, ...(await summaryOf(s.id, actor)) };
}
