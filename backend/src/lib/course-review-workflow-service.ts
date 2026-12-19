// A35 FDB019 — course review workflows: a periodic course review is a QaReview of kind `course_review` (assign a reviewer, due date, checklist, comments, approve or request changes). The pack hands the reviewer the facts: lessons past review date, lessons never reviewed, open improvement actions, and learner ratings (with the small-sample rule).
import { prisma } from "./prisma.js";
import { decideReview, latestReview, loadSubject } from "./qa-review-core.js";
import { assignReviewer } from "./review-assignment-service.js";
import { unreviewedLessons } from "./learning-resource-quality-service.js";
import { getEvaluationSetting } from "./course-evaluation-db.js";
import { summarise } from "./course-evaluation.js";
import { audit, fail } from "./a35-kit.js";

type Actor = { id: string; role: string };
export async function coursePack(courseId: string) {
  const s = await loadSubject("course", courseId);
  const now = new Date();
  const [overdue, unreviewed, actions, rows, setting, last, open] = await Promise.all([
    prisma.lesson.count({
      where: { module: { courseId }, isPublished: true, reviewDueDate: { lt: now } },
    }),
    unreviewedLessons(courseId, 200),
    prisma.courseImprovementAction.count({
      where: { courseId, status: { in: ["OPEN", "IN_PROGRESS"] } },
    }),
    prisma.courseFeedback.findMany({
      where: { courseId, type: "course" },
      select: { rating: true, comment: true },
      take: 2000,
    }),
    getEvaluationSetting(courseId),
    latestReview("course_review", "course", courseId),
    prisma.qaReview.count({
      where: {
        kind: "course_review",
        subjectType: "course",
        subjectId: courseId,
        status: "assigned",
      },
    }),
  ]);
  const rating = summarise(rows, setting.minResponses);
  const flags: string[] = [];
  if (overdue) flags.push(`${overdue} lesson(s) past their review date`);
  if (unreviewed.unreviewed)
    flags.push(`${unreviewed.unreviewed} lesson(s) have no approved content review`);
  if (actions) flags.push(`${actions} improvement action(s) still open`);
  if (!rating.suppressed && rating.average !== null && rating.average < 3.5)
    flags.push(`learner rating ${rating.average} is below 3.5`);
  return {
    courseId,
    title: s.title,
    version: s.version,
    flags,
    lessonsPastReview: overdue,
    lessonsWithoutReview: unreviewed.unreviewed,
    openActions: actions,
    rating: { responses: rating.count, average: rating.average, shown: !rating.suppressed },
    openReviews: open,
    lastReview: last
      ? {
          id: last.id,
          outcome: last.outcome,
          decidedAt: last.decidedAt,
          stale: last.stale || last.subjectVersion !== s.version,
        }
      : null,
  };
}
export const assignCourseReview = (
  courseId: string,
  reviewerId: string,
  dueAt: Date | null | undefined,
  actor: Actor,
) =>
  assignReviewer(
    { kind: "course_review", subjectType: "course", subjectId: courseId, reviewerId, dueAt },
    actor,
  );
/** A review can't be approved while the pack shows lessons far past their review date: the reviewer must say so in the note and request changes instead. */
export async function submitCourseReview(
  reviewId: string,
  input: { checklist: Record<string, boolean>; note?: string | null },
  actor: Actor,
) {
  const r = await prisma.qaReview.findUnique({ where: { id: reviewId } });
  if (!r) return fail(404, "Review not found.");
  const pack = await coursePack(r.subjectId);
  const extra =
    pack.lessonsPastReview > 5
      ? [`${pack.lessonsPastReview} lessons are past their review date`]
      : [];
  const out = await decideReview("course_review", reviewId, actor.id, {
    checklist: input.checklist,
    note: input.note ?? null,
    extraProblems: extra,
  });
  await audit(actor.id, "QA_COURSE_REVIEWED", "QaReview", reviewId, {
    outcome: out.review.outcome,
    flags: pack.flags,
  });
  return { ...out, pack };
}
export async function coursesDueForReview(months = 12, limit = 100) {
  const cutoff = new Date(Date.now() - months * 30 * 86_400_000);
  const courses = await prisma.course.findMany({
    where: { isTemplate: false, archivedAt: null, publishedAt: { not: null } },
    select: { id: true, title: true },
    take: 1000,
  });
  const reviewed = await prisma.qaReview.findMany({
    where: {
      kind: "course_review",
      subjectType: "course",
      subjectId: { in: courses.map((c) => c.id) },
      outcome: "approved",
      decidedAt: { gte: cutoff },
    },
    select: { subjectId: true },
  });
  const open = await prisma.qaReview.findMany({
    where: {
      kind: "course_review",
      status: "assigned",
      subjectId: { in: courses.map((c) => c.id) },
    },
    select: { subjectId: true },
  });
  const ok = new Set([...reviewed, ...open].map((r) => r.subjectId));
  return courses.filter((c) => !ok.has(c.id)).slice(0, limit);
}
