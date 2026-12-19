// A41 GAM017 — gamification analytics for a course (trainers) or the institution (coordinators): participation, points awarded, leaderboard opt-in, learners who hide game features or use the cooperative view, open anti-abuse flags and each challenge's completion. Counts only; no learner is named. Download as csv, pdf or xlsx.
import { prisma } from "./prisma.js";
import { analyticsTable } from "./a41-gam-rules.js";
import { fail, scopeOf, type Actor } from "./a41-kit.js";
export async function table(actor: Actor, courseId?: string, now = new Date()) {
  const scope = await scopeOf(actor);
  if (!scope.staff) return fail(403, "Not allowed.");
  if (courseId ? !scope.all && !scope.courseIds.includes(courseId) : !scope.all)
    return fail(403, courseId ? "That is not your course." : "Choose a course.");
  const enrol = await prisma.enrollment.findMany({
      where: { ...(courseId ? { courseId } : {}), status: { not: "withdrawn" } },
      select: { studentId: true },
      take: 20000,
    }),
    ids = [...new Set(enrol.map((e) => e.studentId))];
  const [pts, lb, prefs, flags, ch] = await Promise.all([
    prisma.pointEvent.groupBy({
      by: ["studentId"],
      where: { studentId: { in: ids }, ...(courseId ? { courseId } : {}), points: { gt: 0 } },
      _sum: { points: true },
    }),
    prisma.leaderboardPreference.count({ where: { studentId: { in: ids }, optedIn: true } }),
    prisma.gamificationPreference.findMany({
      where: { studentId: { in: ids } },
      select: { hideAll: true, cooperativeOnly: true },
      take: 20000,
    }),
    prisma.gamificationAbuseFlag.count({ where: { reviewedAt: null, studentId: { in: ids } } }),
    prisma.learningChallenge.findMany({
      where: { ...(courseId ? { courseId } : {}) },
      orderBy: { startsAt: "desc" },
      take: 10,
    }),
  ]);
  const parts = await prisma.challengeParticipation.findMany({
    where: { challengeId: { in: ch.map((c) => c.id) } },
    select: { challengeId: true, completedAt: true },
    take: 20000,
  });
  return analyticsTable(
    {
      enrolled: ids.length,
      earners: pts.length,
      totalPoints: pts.reduce((n, p) => n + (p._sum.points ?? 0), 0),
      optedIn: lb,
      hidAll: prefs.filter((p) => p.hideAll).length,
      coopOnly: prefs.filter((p) => p.cooperativeOnly).length,
      flags,
      challenges: ch.map((c) => ({
        title: c.title,
        joined: parts.filter((p) => p.challengeId === c.id).length,
        completed: parts.filter((p) => p.challengeId === c.id && p.completedAt).length,
      })),
    },
    now,
  );
}
