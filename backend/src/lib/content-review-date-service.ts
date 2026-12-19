// A35 FDB021 — learning-content review dates: set or extend a lesson's review date (an extension of more than 90 days needs a reason), mark a lesson reviewed (which schedules the next review), and list what is due, overdue or has no date. Uses Lesson.reviewDueDate/lastReviewedAt.
import { prisma } from "./prisma.js";
import { lessonReviewState, nextReviewAfter, reviewDateProblem } from "./a35-fdb-rules.js";
import { audit, fail, teachingCourse } from "./a35-kit.js";

type Actor = { id: string; role: string };
async function lessonCourse(lessonId: string, actor: Actor) {
  const l = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: {
      id: true,
      title: true,
      reviewDueDate: true,
      lastReviewedAt: true,
      module: { select: { courseId: true } },
    },
  });
  if (!l?.module) return fail(404, "Lesson not found.");
  if (!["QA_OFFICER", "DEPARTMENT_HEAD", "SUPER_ADMIN", "PRINCIPAL"].includes(actor.role))
    await teachingCourse(actor, l.module.courseId);
  return { ...l, courseId: l.module.courseId };
}
export async function setReviewDate(
  lessonId: string,
  due: Date | null,
  reason: string | null,
  actor: Actor,
) {
  const l = await lessonCourse(lessonId, actor);
  const bad = reviewDateProblem(due, new Date(), l.reviewDueDate, reason);
  if (bad) fail(400, bad);
  const row = await prisma.lesson.update({
    where: { id: l.id },
    data: { reviewDueDate: due },
    select: { id: true, title: true, reviewDueDate: true, lastReviewedAt: true },
  });
  await audit(actor.id, "CONTENT_REVIEW_DATE_SET", "Lesson", l.id, {
    from: l.reviewDueDate,
    to: due,
    reason,
  });
  return { ...row, state: lessonReviewState(row.reviewDueDate, new Date()) };
}
/** The reviewer confirms the lesson is still right; the next review date follows (default 12 months). */
export async function markReviewed(lessonId: string, months: number, actor: Actor) {
  if (!Number.isInteger(months) || months < 1 || months > 36)
    fail(400, "The next review can be 1 to 36 months away.");
  const l = await lessonCourse(lessonId, actor);
  const now = new Date();
  const next = nextReviewAfter(now, months);
  const row = await prisma.lesson.update({
    where: { id: l.id },
    data: { lastReviewedAt: now, reviewDueDate: next },
    select: { id: true, title: true, reviewDueDate: true, lastReviewedAt: true },
  });
  await audit(actor.id, "CONTENT_REVIEWED", "Lesson", l.id, { next });
  return { ...row, state: lessonReviewState(next, now) };
}
export async function reviewsDue(courseId: string | null, actor: Actor, state?: string) {
  if (
    courseId &&
    !["QA_OFFICER", "DEPARTMENT_HEAD", "SUPER_ADMIN", "PRINCIPAL"].includes(actor.role)
  )
    await teachingCourse(actor, courseId);
  else if (
    !courseId &&
    !["QA_OFFICER", "DEPARTMENT_HEAD", "SUPER_ADMIN", "PRINCIPAL"].includes(actor.role)
  )
    fail(403, "Give a course, or ask the quality office for the institution-wide list.");
  const rows = await prisma.lesson.findMany({
    where: { isPublished: true, ...(courseId ? { module: { courseId } } : {}) },
    select: {
      id: true,
      title: true,
      reviewDueDate: true,
      lastReviewedAt: true,
      module: { select: { courseId: true } },
    },
    take: 3000,
  });
  const now = new Date();
  const out = rows.map((r) => ({
    id: r.id,
    title: r.title,
    courseId: r.module?.courseId ?? null,
    reviewDueDate: r.reviewDueDate,
    lastReviewedAt: r.lastReviewedAt,
    state: lessonReviewState(r.reviewDueDate, now),
  }));
  const counts = { overdue: 0, due_soon: 0, ok: 0, unset: 0 } as Record<string, number>;
  for (const o of out) counts[o.state]++;
  return {
    counts,
    lessons: out
      .filter((o) => (state ? o.state === state : o.state === "overdue" || o.state === "due_soon"))
      .sort((a, b) => (a.reviewDueDate?.getTime() ?? 0) - (b.reviewDueDate?.getTime() ?? 0))
      .slice(0, 300),
  };
}
