// A34 STU035 — self-assessment: the learner rates their confidence (1–5) on each learning outcome of a course; the service sets that beside their actual results on questions linked to the outcome and shows where they are over- or under-confident and what to focus on.
import { prisma } from "./prisma.js";
import { ratingProblem, selfAssessmentSummary } from "./a34-stu-rules.js";
import { audit, fail, myCourses } from "./a34-kit.js";

export async function rate(
  userId: string,
  input: { courseId: string; outcomeId: string; rating: number; note?: string | null },
) {
  const bad = ratingProblem(input.rating);
  if (bad) fail(400, bad);
  const c = (await myCourses(userId)).courses.find((x) => x.courseId === input.courseId);
  if (!c) return fail(404, "You're not enrolled in that course.");
  const course = await prisma.course.findUnique({
    where: { id: input.courseId },
    select: { unitId: true },
  });
  const o = await prisma.learningOutcome.findUnique({
    where: { id: input.outcomeId },
    select: { unitId: true },
  });
  if (!o || o.unitId !== course?.unitId) fail(400, "That outcome isn't part of this course.");
  const row = await prisma.selfAssessment.create({
    data: {
      studentUserId: userId,
      courseId: input.courseId,
      outcomeId: input.outcomeId,
      rating: input.rating,
      note: input.note?.trim() || null,
    },
  });
  await audit(userId, "SELF_ASSESSMENT_ADDED", "SelfAssessment", row.id);
  return row;
}
/** Actual performance per outcome = marks earned / marks available on the learner's own answered questions linked to that outcome. */
export async function actualByOutcome(
  userId: string,
  outcomeIds: string[],
): Promise<Map<string, number>> {
  const rs = await prisma.questionResponse.findMany({
    where: {
      submission: { studentUserId: userId },
      question: { learningOutcomeId: { in: outcomeIds } },
    },
    select: { marksAwarded: true, question: { select: { learningOutcomeId: true, marks: true } } },
    take: 5000,
  });
  const agg = new Map<string, { e: number; m: number }>();
  for (const r of rs) {
    if (r.marksAwarded === null || !r.question.learningOutcomeId) continue;
    const a = agg.get(r.question.learningOutcomeId) ?? { e: 0, m: 0 };
    a.e += r.marksAwarded;
    a.m += r.question.marks;
    agg.set(r.question.learningOutcomeId, a);
  }
  return new Map(
    [...agg].filter(([, a]) => a.m > 0).map(([k, a]) => [k, Math.round((a.e / a.m) * 100)]),
  );
}
export async function myOverview(userId: string, courseId: string) {
  if (!(await myCourses(userId)).courses.some((x) => x.courseId === courseId))
    return fail(404, "You're not enrolled in that course.");
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { unitId: true },
  });
  const outcomes = await prisma.learningOutcome.findMany({
    where: { unitId: course!.unitId },
    select: { id: true, code: true, description: true },
    orderBy: { code: "asc" },
    take: 100,
  });
  const rows = await prisma.selfAssessment.findMany({
    where: { studentUserId: userId, courseId },
    orderBy: { createdAt: "asc" },
    take: 500,
  });
  const sum = selfAssessmentSummary(
    rows,
    await actualByOutcome(
      userId,
      outcomes.map((o) => o.id),
    ),
  );
  const info = new Map(outcomes.map((o) => [o.id, o]));
  return {
    unrated: outcomes
      .filter((o) => !rows.some((r) => r.outcomeId === o.id))
      .map((o) => ({ id: o.id, code: o.code, description: o.description })),
    outcomes: sum.outcomes.map((o) => ({
      ...o,
      code: info.get(o.outcomeId)?.code ?? null,
      description: info.get(o.outcomeId)?.description ?? null,
    })),
    overconfident: sum.overconfident,
    focus: sum.focus,
  };
}
