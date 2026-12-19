// A39 PERF025 — queue backlog monitoring. Measures the media-processing queue (jobs waiting and the age of the oldest) and the retained failures, gives a level (ok / warning at 50 jobs or 30 minutes / critical at 200 jobs or 2 hours) and fires "backlog" alert rules through the shared alert kit. current() is read by the admin console and by graceful degradation.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { backlogLevel } from "./a39-perf-rules.js";
import {
  PERF_READ,
  fire,
  listRules,
  recentEvents,
  removeRule,
  rulesFor,
  saveRule,
  type RuleInput,
} from "./perf-alert-kit.js";
const KIND = "backlog";
export const saveBacklogRule = (actor: { id: string; role: string }, r: RuleInput) =>
  saveRule(KIND, actor, r);
export const removeBacklogRule = (actor: { id: string; role: string }, id: string) =>
  removeRule(KIND, actor, id);
export const backlogRules = (actor: { role: string }) => listRules(KIND, actor);
export const backlogAlerts = (actor: { role: string }) => recentEvents(KIND, actor);
export async function measure(now = new Date()) {
  const [queued, running, failed, oldest, byKind] = await Promise.all([
    prisma.mediaJob.count({ where: { status: "queued" } }),
    prisma.mediaJob.count({ where: { status: "running" } }),
    prisma.mediaJob.count({
      where: { status: "failed", createdAt: { gte: new Date(now.getTime() - 7 * 86_400_000) } },
    }),
    prisma.mediaJob.findFirst({
      where: { status: "queued" },
      orderBy: { createdAt: "asc" },
      select: { createdAt: true },
    }),
    prisma.mediaJob.groupBy({ by: ["kind"], where: { status: "queued" }, _count: { _all: true } }),
  ]);
  const age = oldest ? Math.round((now.getTime() - oldest.createdAt.getTime()) / 60_000) : null;
  return {
    queued,
    running,
    failedLast7d: failed,
    oldestQueuedMinutes: age,
    byKind: Object.fromEntries(byKind.map((k) => [k.kind, k._count._all])),
    level: backlogLevel(queued, age),
  };
}
export async function current(actor: { role: string }) {
  if (!PERF_READ.includes(actor.role)) return fail(403, "Not allowed.");
  return measure();
}
export async function evaluate(now = new Date()) {
  const rules = await rulesFor(KIND),
    m = await measure(now);
  let fired = 0;
  for (const rule of rules)
    if (
      await fire(
        rule,
        m.queued >= rule.threshold,
        m.queued,
        `${m.queued} media job(s) are waiting (limit ${rule.threshold}); the oldest has waited ${m.oldestQueuedMinutes ?? 0} minutes.`,
        now,
      )
    )
      fired++;
  return { rules: rules.length, fired, level: m.level };
}
