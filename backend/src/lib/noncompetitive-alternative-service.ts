// A41 GAM016 — non-competitive alternatives. For learners who do not want rankings: a personal view that compares them only with their own past (this week against last week, personal best week, streak vs own longest) and a cooperative class goal (everyone's lessons completed this week against a target) that shows only a total, never individuals. Available to every learner; the default for those who chose the cooperative view.
import { prisma } from "./prisma.js";
import { addDays, mustBeStudent, scopeOf, fail, type Actor } from "./a41-kit.js";
export const CLASS_GOAL_PER_LEARNER = 3;
export async function view(actor: Actor, courseId: string, now = new Date()) {
  const st = await mustBeStudent(actor),
    scope = await scopeOf(actor);
  if (!scope.courseIds.includes(courseId)) return fail(403, "You are not enrolled in that course.");
  const wk = (from: Date, to: Date) =>
    prisma.pointEvent
      .aggregate({
        where: { studentId: st.id, courseId, createdAt: { gte: from, lt: to } },
        _sum: { points: true },
      })
      .then((r) => r._sum.points ?? 0);
  const [thisWeek, lastWeek] = await Promise.all([
    wk(addDays(now, -7), now),
    wk(addDays(now, -14), addDays(now, -7)),
  ]);
  const history = await prisma.pointEvent.findMany({
    where: { studentId: st.id, courseId, createdAt: { gte: addDays(now, -84) } },
    select: { points: true, createdAt: true },
    take: 5000,
  });
  const byWeek = new Map<number, number>();
  for (const e of history) {
    const w = Math.floor((now.getTime() - e.createdAt.getTime()) / (7 * 86_400_000));
    byWeek.set(w, (byWeek.get(w) ?? 0) + e.points);
  }
  const best = Math.max(0, ...byWeek.values()),
    streak = await prisma.learningStreak.findUnique({ where: { studentId: st.id } });
  const enrolled = await prisma.enrollment.count({
      where: { courseId, status: { not: "withdrawn" } },
    }),
    classLessons = await prisma.pointEvent.count({
      where: { courseId, source: "lesson_complete", createdAt: { gte: addDays(now, -7) } },
    }),
    target = Math.max(CLASS_GOAL_PER_LEARNER, enrolled * CLASS_GOAL_PER_LEARNER);
  return {
    personal: {
      thisWeek,
      lastWeek,
      change: thisWeek - lastWeek,
      personalBestWeek: best,
      message:
        thisWeek > lastWeek
          ? "You are ahead of last week."
          : thisWeek === lastWeek
            ? "Same pace as last week."
            : "A quieter week than last. That is fine; small steps count.",
      streak: streak?.current ?? 0,
      longestStreak: streak?.longest ?? 0,
    },
    classGoal: {
      title: "Lessons completed together this week",
      progress: Math.min(classLessons, target),
      target,
      reached: classLessons >= target,
    },
  };
}
