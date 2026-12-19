// A41 GAM011 — trainer-configured achievement rules. For a course they teach, a trainer sets how many points each kind of action earns (lesson completed, quiz passed, assignment handed in or on time, forum post, attendance, revision session) and a daily cap. A rule overrides the institution default for that course only; rules are validated and audited and can be reset to the default.
import { prisma } from "./prisma.js";
import { DEFAULT_DAILY_CAP, DEFAULT_POINTS, TRIGGERS, ruleProblem } from "./a41-gam-rules.js";
import { audit, fail, type Actor } from "./a41-kit.js";
import { requireTeaches } from "../routes/a33-route-kit.js";
export const defaults = () =>
  TRIGGERS.filter((t) => !["challenge_complete", "milestone"].includes(t)).map((t) => ({
    trigger: t,
    points: DEFAULT_POINTS[t],
    dailyCap: DEFAULT_DAILY_CAP[t] ?? 0,
  }));
export async function forCourse(actor: Actor, courseId: string) {
  await requireTeaches(actor, courseId);
  const rows = await prisma.gamificationRule.findMany({ where: { courseId } });
  const by = new Map(rows.map((r) => [r.trigger, r]));
  return defaults().map((d) => {
    const r = by.get(d.trigger);
    return {
      trigger: d.trigger,
      defaultPoints: d.points,
      defaultDailyCap: d.dailyCap,
      points: r ? r.points : d.points,
      dailyCap: r ? r.dailyCap : d.dailyCap,
      active: r ? r.active : true,
      customised: !!r,
    };
  });
}
export async function set(
  actor: Actor,
  courseId: string,
  o: { trigger: string; points: number; dailyCap: number; active?: boolean },
) {
  await requireTeaches(actor, courseId);
  const bad = ruleProblem(o);
  if (bad) return fail(400, bad);
  const row = await prisma.gamificationRule.upsert({
    where: { courseId_trigger: { courseId, trigger: o.trigger } },
    create: {
      courseId,
      trigger: o.trigger,
      points: o.points,
      dailyCap: o.dailyCap,
      active: o.active ?? true,
      createdById: actor.id,
    },
    update: { points: o.points, dailyCap: o.dailyCap, active: o.active ?? true },
  });
  await audit(actor.id, "GAMIFICATION_RULE_SET", "GamificationRule", row.id, { courseId, ...o });
  return row;
}
export async function reset(actor: Actor, courseId: string, trigger: string) {
  await requireTeaches(actor, courseId);
  const r = await prisma.gamificationRule.deleteMany({ where: { courseId, trigger } });
  if (r.count)
    await audit(actor.id, "GAMIFICATION_RULE_RESET", "GamificationRule", courseId, { trigger });
  return { reset: r.count > 0 };
}
export const ruleFor = (courseId: string | null, trigger: string) =>
  courseId
    ? prisma.gamificationRule.findUnique({ where: { courseId_trigger: { courseId, trigger } } })
    : Promise.resolve(null);
