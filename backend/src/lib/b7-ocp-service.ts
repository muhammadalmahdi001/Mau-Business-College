// B7 QMS-007 observation planner: next-due dates per trainer, observer workload and a nudge to the observers who should act.
import { prisma } from "./prisma.js";
import { audit, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may } from "./b6-util.js";
import * as R from "./b7-ocp-rules.js";

export const READ = [
  "QA_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "AUDITOR",
  "SUPER_ADMIN",
] as const;
export const WORK = ["QA_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"] as const;

async function load(now: Date) {
  const trainers = await prisma.user.findMany({
    where: { role: "TRAINER", isActive: true },
    select: { id: true, createdAt: true },
  });
  const since = new Date(now.getTime() - 2 * 366 * 86_400_000);
  const seen = await prisma.b7DeliveryObservation.findMany({
    where: { observedAt: { gte: since }, status: { not: "draft" } },
    select: { trainerUserId: true, observedAt: true, band: true, status: true, observerId: true },
  });
  const observers = await prisma.user.findMany({
    where: {
      role: { in: ["QA_OFFICER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"] },
      isActive: true,
    },
    select: { id: true },
  });
  return { trainers, seen, observers };
}
export async function plan(actor: Actor, state?: string) {
  may(READ, actor, "The observation plan is for quality and department staff.");
  const now = new Date();
  const { trainers, seen, observers } = await load(now);
  const yearAgo = now.getTime() - 366 * 86_400_000;
  const counts = new Map<string, number>();
  for (const s of seen)
    if (s.observedAt.getTime() >= yearAgo)
      counts.set(s.observerId, (counts.get(s.observerId) ?? 0) + 1);
  const loads = observers.map((o) => ({ observerId: o.id, done: counts.get(o.id) ?? 0 }));
  const plans = trainers.map((t) => R.planFor(t.id, seen, t.createdAt, now));
  const who = await people([...trainers.map((t) => t.id), ...observers.map((o) => o.id)]);
  const items = plans
    .filter((p) => !state || p.state === state)
    .sort((a, b) => a.dueBy.getTime() - b.dueBy.getTime())
    .map((p) => {
      const sug = R.suggestObserver(p.trainerUserId, loads);
      return {
        trainerUserId: p.trainerUserId,
        trainer: nameOf(who, p.trainerUserId),
        lastAt: p.lastAt,
        lastBand: p.lastBand,
        dueBy: p.dueBy,
        state: p.state,
        daysLate: p.daysLate,
        daysLeft: p.daysLeft,
        suggestedObserverId: sug,
        suggestedObserver: sug ? nameOf(who, sug) : null,
      };
    });
  return {
    canNudge: (WORK as readonly string[]).includes(actor.role),
    cycleDays: R.CYCLE_DAYS,
    summary: R.summarise(plans),
    items,
    workload: R.loadSpread(loads).map((l) => ({ ...l, observer: nameOf(who, l.observerId) })),
  };
}
/** Tell each suggested observer which trainers are late; one message per observer. */
export async function nudge(actor: Actor) {
  may(WORK, actor, "Only quality staff send observation reminders.");
  const now = new Date();
  const board = await plan(actor);
  const late = board.items.filter((i) => i.state === "overdue" || i.state === "never");
  const byObserver = new Map<string, string[]>();
  for (const i of late) {
    if (!i.suggestedObserverId) continue;
    const l = byObserver.get(i.suggestedObserverId) ?? [];
    l.push(
      `${i.trainer}: ${R.nudgeText({ trainerUserId: i.trainerUserId, lastAt: i.lastAt, lastBand: i.lastBand, dueBy: i.dueBy, state: i.state, daysLate: i.daysLate, daysLeft: i.daysLeft }, now)}`,
    );
    byObserver.set(i.suggestedObserverId, l);
  }
  for (const [id, lines] of byObserver)
    await notify([id], "Observations due", lines.slice(0, 8).join("\n"));
  await audit(actor, "b7.observation.nudge", "B7DeliveryObservation", "plan", {
    observers: byObserver.size,
    trainers: late.length,
  });
  return { observers: byObserver.size, trainers: late.length };
}
