// A34 TRN043 — course evaluation review: the trainer's view of learner ratings (course and trainer) with the small-sample rule from COURSE evaluation settings, comments only once enough responses exist, a month-by-month trend, flags, and a written reply the department can read.
import { prisma } from "./prisma.js";
import { evaluationReview, evaluationTrend, replyProblem } from "./a34-trn-rules.js";
import { getEvaluationSetting } from "./course-evaluation-db.js";
import { canViewCourseAsStaff, canTeachCourse } from "./course-access.js";
import { audit, fail } from "./a34-kit.js";
import { hiddenIds } from "./feedback-moderation-service.js"; // A35 FDB016
import { courseCommentAccess } from "./feedback-confidentiality-service.js"; // A35 FDB015
import { trainerSurveyForReview } from "./trainer-feedback-service.js"; // A35 FDB003

type Actor = { id: string; role: string };
export async function reviewCourse(courseId: string, actor: Actor) {
  if (!(await canViewCourseAsStaff(actor, courseId)))
    fail(403, "You can't see this course's evaluation.");
  const setting = await getEvaluationSetting(courseId);
  const rows = await prisma.courseFeedback.findMany({
    where: { courseId },
    orderBy: { createdAt: "desc" },
    take: 2000,
  });
  const r = evaluationReview(rows, setting.minResponses);
  const trend = evaluationTrend(rows);
  const hidden = await hiddenIds(
    "course_feedback",
    rows.map((x) => x.id),
  );
  const access = await courseCommentAccess(courseId, actor);
  const comments =
    r.course.enough && access.mayReadComments
      ? rows
          .filter((x) => x.comment?.trim() && !hidden.has(x.id))
          .slice(0, 50)
          .map((x) => ({
            type: x.type,
            rating: x.rating,
            comment: x.comment,
            month: x.createdAt.toISOString().slice(0, 7),
          }))
      : [];
  const replies = await prisma.courseEvaluationReply.findMany({
    where: { courseId },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
  const trainerSurvey = await trainerSurveyForReview(courseId, actor); // A35 FDB003: the per-trainer survey result sits beside the ratings
  return {
    courseId,
    minResponses: setting.minResponses,
    ...r,
    trend,
    comments,
    trainerSurvey,
    replies,
    note: r.course.enough
      ? null
      : `Results are shown once ${setting.minResponses} learners have responded, so no one can be identified.`,
  };
}
export async function replyToEvaluation(courseId: string, body: string, actor: Actor) {
  if (!(await canTeachCourse(actor, courseId))) fail(403, "Only the course's trainers can reply.");
  const bad = replyProblem(body);
  if (bad) fail(400, bad);
  const setting = await getEvaluationSetting(courseId);
  const n = await prisma.courseFeedback.count({ where: { courseId } });
  if (n < setting.minResponses) fail(409, "There are not enough responses to reply to yet.");
  const row = await prisma.courseEvaluationReply.create({
    data: { courseId, trainerUserId: actor.id, body: body.trim() },
  });
  await audit(actor.id, "COURSE_EVALUATION_REPLY", "Course", courseId, { replyId: row.id });
  return row;
}
/** Department view: courses with an evaluation flag, so a head can follow up. */
export async function flaggedCourses(actor: Actor) {
  if (
    ![
      "SUPER_ADMIN",
      "PRINCIPAL",
      "DEPUTY_PRINCIPAL",
      "DEPARTMENT_HEAD",
      "QA_OFFICER",
      "PROGRAMME_COORDINATOR",
    ].includes(actor.role)
  )
    fail(403, "You can't see this overview.");
  const groups = await prisma.courseFeedback
    .groupBy({
      by: ["courseId"],
      _count: { _all: true },
      having: { courseId: { _count: { gte: 3 } } } as never,
    })
    .catch(() => []);
  const out = [];
  for (const g of groups.slice(0, 200)) {
    const rows = await prisma.courseFeedback.findMany({
      where: { courseId: g.courseId },
      select: { type: true, rating: true, comment: true, createdAt: true },
      take: 1000,
    });
    const setting = await getEvaluationSetting(g.courseId);
    const r = evaluationReview(rows, setting.minResponses);
    const flags = r.flags.filter((f) => f !== "too_few_responses_to_report");
    if (flags.length)
      out.push({
        courseId: g.courseId,
        flags,
        courseAverage: r.course.average,
        trainerAverage: r.trainer.average,
        responses: r.course.n,
      });
  }
  return out.sort((a, b) => (a.courseAverage ?? 5) - (b.courseAverage ?? 5));
}
