// A42 PATH015 — learner goal selection. A learner picks a goal (a set of units by a date), sees progress and the weekly pace needed, and can complete or drop the goal. Goals are private to the learner and the trainers who teach them.
import { prisma } from "./prisma.js";
import { goalProblem, goalProgress } from "./a42-path-rules.js";
import { fail, audit, mustBeStudent, type Actor } from "./a42-kit.js";
export async function create(
  actor: Actor,
  i: { title: string; pathId?: string; targetDate?: Date; targetUnitIds?: string[] },
  now = new Date(),
) {
  const st = await mustBeStudent(actor);
  const bad = goalProblem(
    { title: i.title, targetDate: i.targetDate, targetUnitIds: i.targetUnitIds },
    now,
  );
  if (bad) return fail(400, bad);
  if ((await prisma.pathGoal.count({ where: { studentId: st.id, status: "active" } })) >= 10)
    return fail(409, "You have 10 active goals. Finish or drop one first.");
  if (i.targetUnitIds?.length) {
    const ok = await prisma.enrollment.count({
      where: { studentId: st.id, unitId: { in: i.targetUnitIds } },
    });
    const onPath = i.pathId
      ? await prisma.learningPathStep.count({
          where: { pathId: i.pathId, unitId: { in: i.targetUnitIds } },
        })
      : 0;
    if (ok + onPath === 0)
      return fail(400, "Pick units you are enrolled in or that are on the chosen path.");
  }
  const g = await prisma.pathGoal.create({
    data: {
      studentId: st.id,
      pathId: i.pathId ?? null,
      title: i.title.trim().slice(0, 160),
      targetDate: i.targetDate ?? null,
      targetUnitIds: (i.targetUnitIds ?? []) as object,
    },
  });
  await audit(actor.id, "path.goal.create", "PathGoal", g.id);
  return g;
}
export async function mine(actor: Actor, now = new Date()) {
  const st = await mustBeStudent(actor);
  const gs = await prisma.pathGoal.findMany({
    where: { studentId: st.id, status: { in: ["active", "achieved"] } },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  const done = (
    await prisma.enrollment.findMany({
      where: { studentId: st.id, status: "completed" },
      select: { unitId: true },
    })
  ).map((e) => e.unitId);
  return gs.map((g) => ({
    ...g,
    progress: goalProgress(
      { targetUnitIds: (g.targetUnitIds as string[]) ?? [], targetDate: g.targetDate },
      done,
      now,
    ),
  }));
}
export async function close(actor: Actor, id: string, status: "achieved" | "dropped") {
  const st = await mustBeStudent(actor);
  const g = await prisma.pathGoal.findUnique({ where: { id } });
  if (!g || g.studentId !== st.id) return fail(404, "Goal not found.");
  return prisma.pathGoal.update({ where: { id }, data: { status } });
}
