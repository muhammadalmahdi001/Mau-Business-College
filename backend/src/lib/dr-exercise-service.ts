// A39 BKP013 — recovery checklists. startExercise() copies the steps of the approved recovery plan into a checklist (a drill or a real incident), tick() records who finished each step and when, and close() requires every step done, records the minutes taken and the service concerned (feeding the RTO report). Counts of key records are captured at start so post-recovery reconciliation (BKP019) has a baseline.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  exerciseMinutes,
  newTicks,
  nextStep,
  progressPct,
  tickStep,
  type Tick,
} from "./a39-bkp-rules.js";
import { captureCounts } from "./post-recovery-reconciliation-service.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"],
  READ = [...ADMINS, "AUDITOR", "PRINCIPAL", "QA_OFFICER"];
export async function start(
  actor: { id: string; role: string },
  e: { scenario: string; kind?: "exercise" | "incident"; service?: string },
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const plan = await prisma.disasterRecoveryPlan.findFirst({
    where: { status: "approved" },
    orderBy: { version: "desc" },
  });
  if (!plan) return fail(409, "There is no approved recovery plan to follow. Approve one first.");
  const open = await prisma.drExercise.findFirst({
    where: { status: "open", scenario: e.scenario },
  });
  if (open) return fail(409, "An exercise for this scenario is already open.");
  const keys = (plan.steps as { key: string }[]).map((s) => s.key);
  const row = await prisma.drExercise.create({
    data: {
      kind: e.kind ?? "exercise",
      scenario: e.scenario,
      service: e.service ?? null,
      planVersion: plan.version,
      ticks: newTicks(keys) as never,
      startedById: actor.id,
      before: (await captureCounts()) as never,
    },
  });
  await audit(actor.id, "DR_EXERCISE_STARTED", "DrExercise", row.id, {
    scenario: e.scenario,
    kind: row.kind,
  });
  return { ...row, next: nextStep(newTicks(keys)) };
}
export async function tick(
  actor: { id: string; role: string },
  id: string,
  key: string,
  note?: string,
  now = new Date(),
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const e = await prisma.drExercise.findUnique({ where: { id } });
  if (!e) return fail(404, "No such exercise.");
  if (e.status !== "open") return fail(409, "This exercise is closed.");
  let ticks: Tick[];
  try {
    ticks = tickStep(e.ticks as Tick[], key, actor.id, now, note);
  } catch {
    return fail(400, "That step is not in the plan.");
  }
  await prisma.drExercise.update({ where: { id }, data: { ticks: ticks as never } });
  return { progressPct: progressPct(ticks), next: nextStep(ticks) };
}
export async function close(actor: { id: string; role: string }, id: string, now = new Date()) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const e = await prisma.drExercise.findUnique({ where: { id } });
  if (!e) return fail(404, "No such exercise.");
  if (e.status !== "open") return fail(409, "Already closed.");
  const left = (e.ticks as Tick[]).filter((t) => !t.doneAt).map((t) => t.key);
  if (left.length) return fail(409, `Steps not done: ${left.join(", ")}.`);
  const minutes = exerciseMinutes(e.startedAt, now);
  const row = await prisma.drExercise.update({
    where: { id },
    data: { status: "closed", endedAt: now, minutesTaken: minutes, closedById: actor.id },
  });
  await audit(actor.id, "DR_EXERCISE_CLOSED", "DrExercise", id, { minutes });
  return { id, minutesTaken: minutes, status: row.status };
}
export async function get(actor: { role: string }, id: string) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const e = await prisma.drExercise.findUnique({ where: { id } });
  return e
    ? { ...e, progressPct: progressPct(e.ticks as Tick[]), next: nextStep(e.ticks as Tick[]) }
    : fail(404, "No such exercise.");
}
export const list = async (actor: { role: string }) =>
  READ.includes(actor.role)
    ? prisma.drExercise.findMany({ orderBy: { startedAt: "desc" }, take: 50 })
    : fail(403, "Not allowed.");
