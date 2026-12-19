// A41 GAM008 — personalised achievement goals. A learner sets their own goal (earn N points, complete N lessons, reach an N-day streak, hand in N assignments) with an optional deadline; progress counts from the moment the goal was set (baseline). Reaching it is recorded once with a celebration; a missed deadline closes the goal as "missed" without penalty.
import { prisma } from "./prisma.js";
import { goalProblem, goalProgress, GOAL_METRICS } from "./a41-gam-rules.js";
import { audit, fail, mustBeStudent, type Actor } from "./a41-kit.js";
export const metrics = () => GOAL_METRICS;
async function current(metric: string, st: { id: string; userId: string }) {
  switch (metric) {
    case "points":
      return (
        (await prisma.pointEvent.aggregate({ where: { studentId: st.id }, _sum: { points: true } }))
          ._sum.points ?? 0
      );
    case "lessons":
      return prisma.pointEvent.count({ where: { studentId: st.id, source: "lesson_complete" } });
    case "assignments":
      return prisma.pointEvent.count({ where: { studentId: st.id, source: "assignment_submit" } });
    default:
      return (
        (await prisma.learningStreak.findUnique({ where: { studentId: st.id } }))?.current ?? 0
      );
  }
}
export async function create(
  actor: Actor,
  o: { title: string; metric: string; target: number; deadline?: string },
  now = new Date(),
) {
  const st = await mustBeStudent(actor),
    deadline = o.deadline ? new Date(o.deadline) : null,
    bad = goalProblem({ ...o, deadline }, now);
  if (bad) return fail(400, bad);
  if ((await prisma.achievementGoal.count({ where: { studentId: st.id, status: "active" } })) >= 5)
    return fail(409, "You can have 5 active goals at a time.");
  const baseline = o.metric === "streak_days" ? 0 : await current(o.metric, st),
    row = await prisma.achievementGoal.create({
      data: {
        studentId: st.id,
        title: o.title.trim(),
        metric: o.metric,
        target: o.target,
        baseline,
        deadline,
      },
    });
  await audit(actor.id, "GOAL_CREATED", "AchievementGoal", row.id, { metric: o.metric });
  return row;
}
export async function mine(actor: Actor, now = new Date()) {
  const st = await mustBeStudent(actor),
    rows = await prisma.achievementGoal.findMany({
      where: { studentId: st.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    out = [];
  for (const g of rows) {
    if (g.status !== "active") {
      out.push({
        id: g.id,
        title: g.title,
        metric: g.metric,
        status: g.status,
        ...goalProgress(
          g.baseline,
          g.status === "achieved" ? g.baseline + g.target : g.baseline,
          g.target,
        ),
        deadline: g.deadline,
      });
      continue;
    }
    const p = goalProgress(g.baseline, await current(g.metric, st), g.target);
    let status = g.status;
    if (p.achieved) {
      status = "achieved";
      await prisma.achievementGoal.update({
        where: { id: g.id },
        data: { status, achievedAt: now },
      });
      await (
        await import("./progress-celebration-service.js")
      ).create(st, "goal", "Goal reached", g.title, null);
    } else if (g.deadline && g.deadline < now) {
      status = "missed";
      await prisma.achievementGoal.update({ where: { id: g.id }, data: { status } });
    }
    out.push({ id: g.id, title: g.title, metric: g.metric, status, ...p, deadline: g.deadline });
  }
  return out;
}
export async function drop(actor: Actor, id: string) {
  const st = await mustBeStudent(actor),
    r = await prisma.achievementGoal.deleteMany({
      where: { id, studentId: st.id, status: "active" },
    });
  return r.count ? { dropped: true } : fail(404, "No active goal with that id.");
}
