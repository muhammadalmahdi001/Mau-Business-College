// A34 STU010 — personal learning goals: a learner sets goals with target dates, records progress, and sees whether each is on track, behind or overdue; reaching 100% marks it achieved; goals feed the reminder service.
import { prisma } from "./prisma.js";
import { goalHealth, goalProblem, progressProblem } from "./a34-stu-rules.js";
import { audit, fail, myCourses } from "./a34-kit.js";

export async function addGoal(
  userId: string,
  input: {
    title: string;
    courseId?: string | null;
    targetDate?: Date | null;
    note?: string | null;
  },
) {
  const active = await prisma.learningGoal.count({
    where: { studentUserId: userId, status: "active" },
  });
  const bad = goalProblem({
    title: input.title,
    targetDate: input.targetDate ?? null,
    now: new Date(),
    activeGoals: active,
  });
  if (bad) fail(400, bad);
  if (
    input.courseId &&
    !(await myCourses(userId)).courses.some((c) => c.courseId === input.courseId)
  )
    fail(404, "You're not enrolled in that course.");
  const row = await prisma.learningGoal.create({
    data: {
      studentUserId: userId,
      title: input.title.trim(),
      courseId: input.courseId ?? null,
      targetDate: input.targetDate ?? null,
      note: input.note?.trim() || null,
    },
  });
  await audit(userId, "LEARNING_GOAL_ADDED", "LearningGoal", row.id);
  return row;
}
export async function updateProgress(userId: string, id: string, progress: number) {
  const bad = progressProblem(progress);
  if (bad) fail(400, bad);
  const g = await prisma.learningGoal.findUnique({ where: { id } });
  if (!g || g.studentUserId !== userId) return fail(404, "Goal not found.");
  if (g.status !== "active") fail(409, `That goal is ${g.status}.`);
  return prisma.learningGoal.update({
    where: { id },
    data: { progress, ...(progress === 100 ? { status: "achieved", achievedAt: new Date() } : {}) },
  });
}
export async function dropGoal(userId: string, id: string) {
  const g = await prisma.learningGoal.findUnique({ where: { id } });
  if (!g || g.studentUserId !== userId) return fail(404, "Goal not found.");
  if (g.status !== "active") fail(409, `That goal is already ${g.status}.`);
  return prisma.learningGoal.update({ where: { id }, data: { status: "dropped" } });
}
export async function myGoals(userId: string, now = new Date()) {
  const rows = await prisma.learningGoal.findMany({
    where: { studentUserId: userId },
    orderBy: [{ status: "asc" }, { targetDate: "asc" }],
    take: 100,
  });
  const withH = rows.map((g) => ({ ...g, health: goalHealth(g, now) }));
  return {
    goals: withH,
    active: withH.filter((g) => g.status === "active").length,
    achieved: withH.filter((g) => g.status === "achieved").length,
    needAttention: withH.filter((g) => g.health === "behind" || g.health === "overdue").length,
  };
}
