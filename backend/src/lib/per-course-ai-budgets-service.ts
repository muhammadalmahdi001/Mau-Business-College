// A45 AI051 — per-course AI budgets: a monthly token and cost allowance for each course, measured from the call log, enforced before a call and reported to trainers.
import { prisma } from "./prisma.js";
import {
  courseBudgetProblem,
  courseBudgetStatus,
  monthKey,
  type CourseBudget,
} from "./a45-ai-rules.js";
import {
  fail,
  audit,
  mustBudgetAi,
  mustViewAi,
  mustTeachCourse,
  monthStart,
  type Actor,
} from "./a45-ai-kit.js";

export type BudgetInput = {
  monthlyTokens: number;
  monthlyCost: number;
  alertPct?: number;
  enabled?: boolean;
};
export async function set(actor: Actor, courseId: string, input: BudgetInput) {
  mustBudgetAi(actor);
  const b: CourseBudget = {
    monthlyTokens: input.monthlyTokens,
    monthlyCost: input.monthlyCost,
    alertPct: input.alertPct ?? 80,
  };
  const bad = courseBudgetProblem(b);
  if (bad) fail(400, bad);
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { id: true } });
  if (!course) return fail(404, "Course not found.");
  const row = await prisma.a45AiCourseBudget.upsert({
    where: { courseId },
    create: { courseId, ...b, enabled: input.enabled ?? true, updatedById: actor.id },
    update: { ...b, enabled: input.enabled ?? true, updatedById: actor.id, updatedAt: new Date() },
  });
  await audit(actor.id, "ai.budget.set", "A45AiCourseBudget", row.id, { courseId, ...b });
  return row;
}
export async function used(courseId: string, now = new Date()) {
  const rows = await prisma.a45AiCallLog.findMany({
    where: { courseId, createdAt: { gte: monthStart(now) }, outcome: "ok" },
    select: { promptTokens: true, responseTokens: true, costEstimate: true, cached: true },
    take: 100_000,
  });
  let cost: number | null = null;
  for (const r of rows) if (r.costEstimate !== null) cost = (cost ?? 0) + r.costEstimate;
  return {
    tokens: rows.reduce((s, r) => s + r.promptTokens + r.responseTokens, 0),
    cost,
    calls: rows.length,
    cached: rows.filter((r) => r.cached).length,
  };
}
/** Where one course stands this month. Trainers of the course and AI viewers may read it. */
export async function status(actor: Actor, courseId: string, now = new Date()) {
  try {
    mustViewAi(actor);
  } catch {
    await mustTeachCourse(actor, courseId);
  }
  const b = await prisma.a45AiCourseBudget.findUnique({ where: { courseId } });
  const u = await used(courseId, now);
  if (!b)
    return {
      courseId,
      month: monthKey(now),
      budget: null,
      used: u,
      level: "ok" as const,
      pct: 0,
      note: "No budget is set for this course; only the institution-wide limits apply.",
    };
  return {
    courseId,
    month: monthKey(now),
    budget: b,
    used: u,
    ...courseBudgetStatus({ tokens: u.tokens, cost: u.cost }, b),
  };
}
/** Called by the gateway before a call: false when the course has used its whole allowance. */
export async function admit(
  courseId: string | null | undefined,
  now = new Date(),
): Promise<{ allowed: boolean; rule: string; message?: string; pct?: number }> {
  if (!courseId) return { allowed: true, rule: "no_course_budget" };
  const b = await prisma.a45AiCourseBudget.findUnique({ where: { courseId } }).catch(() => null);
  if (!b || !b.enabled) return { allowed: true, rule: "no_course_budget" };
  const u = await used(courseId, now);
  const s = courseBudgetStatus({ tokens: u.tokens, cost: u.cost }, b);
  return s.level === "over"
    ? {
        allowed: false,
        rule: "course_budget_used",
        pct: s.pct,
        message:
          "This course has used its AI allowance for the month. Ask your trainer or the administrator.",
      }
    : { allowed: true, rule: "course_budget_ok", pct: s.pct };
}
export async function list(actor: Actor, now = new Date()) {
  mustViewAi(actor);
  const rows = await prisma.a45AiCourseBudget.findMany({
    orderBy: { updatedAt: "desc" },
    take: 500,
  });
  return Promise.all(
    rows.map(async (b) => {
      const u = await used(b.courseId, now);
      return { ...b, used: u, ...courseBudgetStatus({ tokens: u.tokens, cost: u.cost }, b) };
    }),
  );
}
export async function remove(actor: Actor, courseId: string) {
  mustBudgetAi(actor);
  const r = await prisma.a45AiCourseBudget.deleteMany({ where: { courseId } });
  if (!r.count) return fail(404, "That course has no budget.");
  await audit(actor.id, "ai.budget.remove", "A45AiCourseBudget", courseId, {});
  return { removed: true };
}
