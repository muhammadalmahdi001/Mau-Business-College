// A45 AI086 — AI budget alerts: when a course or the whole institution crosses its warning percentage or its limit, administrators (and the course's trainer) are told once per level per month, and the alert stays on a list until someone acknowledges it.
import { prisma } from "./prisma.js";
import { courseBudgetStatus, monthKey, alertWanted, alertMessage } from "./a45-ai-rules.js";
import { used } from "./per-course-ai-budgets-service.js";
import {
  audit,
  notify,
  mustViewAi,
  mustAdminAi,
  aiAdminIds,
  fail,
  type Actor,
} from "./a45-ai-kit.js";

export async function evaluate(now = new Date()) {
  const budgets = await prisma.a45AiCourseBudget.findMany({ where: { enabled: true }, take: 2000 });
  const month = monthKey(now);
  const fired: { courseId: string; level: string; pct: number }[] = [];
  for (const b of budgets) {
    const u = await used(b.courseId, now);
    const s = courseBudgetStatus({ tokens: u.tokens, cost: u.cost }, b);
    if (s.level === "ok") continue;
    const done = (
      await prisma.a45AiBudgetAlert.findMany({
        where: { scope: "course", scopeId: b.courseId, month },
        select: { level: true },
      })
    ).map((x) => x.level);
    const lvl = alertWanted(s.level, done);
    if (!lvl) continue;
    const course = await prisma.course
      .findUnique({
        where: { id: b.courseId },
        select: { title: true, trainer: { select: { userId: true } } },
      })
      .catch(() => null);
    const msg = alertMessage("course", course?.title ?? b.courseId, lvl, s.pct);
    await prisma.a45AiBudgetAlert.create({
      data: { scope: "course", scopeId: b.courseId, month, level: lvl, pct: s.pct, message: msg },
    });
    fired.push({ courseId: b.courseId, level: lvl, pct: s.pct });
    const to = new Set(await aiAdminIds());
    if (course?.trainer?.userId) to.add(course.trainer.userId);
    for (const id of to)
      await notify(id, lvl === "over" ? "AI allowance used up" : "AI allowance warning", msg).catch(
        () => undefined,
      );
  }
  return fired;
}
export async function open(actor: Actor) {
  mustViewAi(actor);
  return prisma.a45AiBudgetAlert.findMany({
    where: { acknowledgedAt: null },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
export async function acknowledge(actor: Actor, id: string) {
  mustAdminAi(actor);
  const a = await prisma.a45AiBudgetAlert.findUnique({ where: { id } });
  if (!a) return fail(404, "Alert not found.");
  if (a.acknowledgedAt) return fail(409, "Already acknowledged.");
  const r = await prisma.a45AiBudgetAlert.update({
    where: { id },
    data: { acknowledgedAt: new Date(), acknowledgedById: actor.id },
  });
  await audit(actor.id, "ai.alert.ack", "A45AiBudgetAlert", id, {});
  return r;
}
export async function runNow(actor: Actor) {
  mustAdminAi(actor);
  return { fired: await evaluate() };
}
