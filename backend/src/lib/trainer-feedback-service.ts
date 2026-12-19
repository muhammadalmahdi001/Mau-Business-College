// A35 FDB003 — trainer feedback forms: a per-trainer, per-course form for learners enrolled in a course that trainer teaches. The summary feeds the course-evaluation review a trainer already reads (TRN043).
import { prisma } from "./prisma.js";
import {
  ensureSurvey,
  hasAnswered,
  questionsOf,
  submitResponse,
  summaryOf,
  type Actor,
} from "./survey-core.js";
import { fail, myCourses } from "./a35-kit.js";
import { canViewCourseAsStaff } from "./course-access.js";

async function courseTrainer(courseId: string) {
  const c = await prisma.course.findUnique({
    where: { id: courseId },
    select: { id: true, title: true, trainerId: true, trainer: { select: { fullName: true } } },
  });
  if (!c) return fail(404, "Course not found.");
  if (!c.trainerId) return fail(409, "This course has no trainer to give feedback on.");
  return {
    id: c.id,
    title: c.title,
    trainerId: c.trainerId,
    trainerName: c.trainer?.fullName ?? "Trainer",
  };
}
export async function trainerForm(courseId: string, userId: string) {
  const c = await courseTrainer(courseId);
  if (!(await myCourses(userId)).courses.some((x) => x.courseId === courseId))
    fail(403, "You can give feedback on trainers of courses you are enrolled in.");
  const s = await ensureSurvey(
    "trainer",
    { targetType: "trainer", targetId: c.trainerId, courseId },
    userId,
    {
      title: `Trainer feedback: ${c.trainerName}`,
      anonymous: true,
      confidentiality: "comments_to_qa",
      minResponses: 5,
    },
  );
  return {
    surveyId: s.id,
    trainer: { id: c.trainerId, name: c.trainerName },
    course: { id: c.id, title: c.title },
    questions: await questionsOf(s.id),
    anonymous: s.anonymous,
    answered: await hasAnswered(s, userId),
  };
}
export async function submitTrainerFeedback(
  courseId: string,
  userId: string,
  answers: { questionId: string; value: unknown }[],
) {
  const f = await trainerForm(courseId, userId);
  return submitResponse(f.surveyId, userId, answers);
}
/** Staff view for one course's trainer; nothing shows below the minimum number of responses. */
export async function trainerFeedbackSummary(courseId: string, actor: Actor) {
  if (!(await canViewCourseAsStaff(actor, courseId)))
    fail(403, "You can't see this course's trainer feedback.");
  const c = await courseTrainer(courseId);
  const s = await prisma.survey.findFirst({
    where: {
      kind: "trainer",
      targetType: "trainer",
      targetId: c.trainerId,
      courseId,
      isTemplate: false,
    },
    orderBy: { createdAt: "asc" },
  });
  if (!s)
    return {
      trainer: c.trainerName,
      responses: 0,
      questions: [],
      note: "No trainer feedback has been collected for this course yet.",
    };
  return { trainer: c.trainerName, ...(await summaryOf(s.id, actor)) };
}
/** Used by the course-evaluation review: the trainer survey result for a course, or null when none exists or too few responded. */
export async function trainerSurveyForReview(courseId: string, actor: Actor) {
  try {
    const r = await trainerFeedbackSummary(courseId, actor);
    return "questions" in r && r.questions.length ? r : null;
  } catch {
    return null;
  }
}
