// A41 GAM009 — optional leaderboards. Off unless the course/institution allows them AND the learner has opted in (opt-in is per learner, default off). Only opted-in learners appear, under their nickname; the board ranks points earned in the chosen period (week, month, all) for one course; ties share a rank; each viewer also sees their own rank. Learners who hide leaderboards never see one.
import { prisma } from "./prisma.js";
import { leaderboard } from "./a41-gam-rules.js";
import { effective } from "./gamification-configuration-service.js";
import { addDays, fail, mustBeStudent, scopeOf, type Actor } from "./a41-kit.js";
export const periods = () => ["week", "month", "all"];
export async function board(actor: Actor, courseId: string, period = "week", now = new Date()) {
  const st = await mustBeStudent(actor),
    scope = await scopeOf(actor);
  if (!scope.courseIds.includes(courseId)) return fail(403, "You are not enrolled in that course.");
  if (!periods().includes(period)) return fail(400, "Period: week, month or all.");
  const [cfg, mypref, mygp] = await Promise.all([
    effective(courseId),
    prisma.leaderboardPreference.findUnique({ where: { studentId: st.id } }),
    prisma.gamificationPreference.findUnique({ where: { studentId: st.id } }),
  ]);
  if (!cfg.enabled || !cfg.leaderboardsEnabled)
    return { available: false, reason: "Leaderboards are not switched on for this course." };
  if (mygp?.hideAll || mygp?.hideLeaderboards || mygp?.cooperativeOnly)
    return { available: false, reason: "You chose not to see leaderboards." };
  if (!mypref?.optedIn)
    return {
      available: false,
      reason: "Join the leaderboard first. It is optional and you can leave any time.",
    };
  const from =
      period === "week" ? addDays(now, -7) : period === "month" ? addDays(now, -30) : new Date(0),
    opted = await prisma.leaderboardPreference.findMany({ where: { optedIn: true }, take: 2000 });
  const enrolled = new Set(
    (
      await prisma.enrollment.findMany({
        where: { courseId, status: { not: "withdrawn" } },
        select: { studentId: true },
        take: 2000,
      })
    ).map((e) => e.studentId),
  );
  const inScope = opted.filter((o) => enrolled.has(o.studentId));
  const sums = await prisma.pointEvent.groupBy({
      by: ["studentId"],
      where: {
        courseId,
        studentId: { in: inScope.map((o) => o.studentId) },
        createdAt: { gte: from },
        source: { notIn: ["challenge_complete", "milestone"] },
      },
      _sum: { points: true },
    }),
    pts = new Map(sums.map((s) => [s.studentId, s._sum.points ?? 0]));
  return {
    available: true,
    period,
    ...leaderboard(
      inScope.map((o) => ({
        studentId: o.studentId,
        points: pts.get(o.studentId) ?? 0,
        alias: o.alias,
        showPoints: o.showPoints,
      })),
      st.id,
    ),
  };
}
export async function join(actor: Actor, alias: string) {
  return (await import("./leaderboard-privacy-setting-service.js")).set(actor, {
    optedIn: true,
    alias,
  });
}
export async function leave(actor: Actor) {
  return (await import("./leaderboard-privacy-setting-service.js")).set(actor, { optedIn: false });
}
