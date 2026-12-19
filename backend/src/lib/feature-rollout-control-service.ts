// A41 REL014 — feature rollout controls. A staged rollout of a feature flag: stages such as 5% → 25% → 50% → 100%. Starting it sets the flag to the first stage; advancing moves to the next only after the current stage has run for 30 minutes; halting turns the flag off at once with a reason; resuming restarts from the first stage. Each change goes through the feature flag service (so users keep the stable per-user bucket) and into the deployment audit.
import { prisma } from "./prisma.js";
import { STAGES, canAdvance, rolloutProblem } from "./a41-rel-rules.js";
import { save } from "./feature-flag-service.js";
import { fail, type Actor } from "./a41-kit.js";
import { mustManage, mustRead } from "./release-kit.js";
import { append } from "./deployment-audit-record-service.js";
const desc = (key: string) => `Staged rollout of ${key}`;
const setPct = (actor: Actor, key: string, percent: number, enabled: boolean) =>
  save(actor, { key, description: desc(key), enabled, percent });
export const defaultStages = () => STAGES;
export async function start(
  actor: Actor,
  o: { flagKey: string; releaseId?: string; stages?: number[] },
) {
  mustManage(actor);
  const stages = o.stages ?? STAGES,
    bad = rolloutProblem(o.flagKey, stages);
  if (bad) return fail(400, bad);
  const live = await prisma.releaseRollout.findFirst({
    where: { flagKey: o.flagKey, status: { in: ["running", "halted"] } },
  });
  if (live) return fail(409, `There is already a ${live.status} rollout for this flag.`);
  await setPct(actor, o.flagKey, stages[0], true);
  const row = await prisma.releaseRollout.create({
    data: { flagKey: o.flagKey, releaseId: o.releaseId ?? null, stages, updatedById: actor.id },
  });
  await append(actor.id, "ROLLOUT_STARTED", {
    releaseId: o.releaseId,
    detail: { flagKey: o.flagKey, stage: stages[0] },
  });
  return row;
}
export async function advance(actor: Actor, id: string, now = new Date()) {
  mustManage(actor);
  const r = await prisma.releaseRollout.findUnique({ where: { id } });
  if (!r) return fail(404, "Rollout not found.");
  const stages = r.stages as number[],
    why = canAdvance(
      { status: r.status, currentStage: r.currentStage, stages, stageStartedAt: r.updatedAt },
      now,
    );
  if (why) return fail(409, why);
  const next = r.currentStage + 1;
  await setPct(actor, r.flagKey, stages[next], true);
  const u = await prisma.releaseRollout.update({
    where: { id },
    data: {
      currentStage: next,
      status: next === stages.length - 1 ? "complete" : "running",
      updatedById: actor.id,
      updatedAt: now,
    },
  });
  await append(actor.id, "ROLLOUT_ADVANCED", {
    releaseId: r.releaseId,
    detail: { flagKey: r.flagKey, percent: stages[next] },
  });
  return u;
}
export async function halt(actor: Actor, id: string, reason: string) {
  mustManage(actor);
  if (reason.trim().length < 10)
    return fail(400, "Say why you are halting (at least 10 characters).");
  const r = await prisma.releaseRollout.findUnique({ where: { id } });
  if (!r) return fail(404, "Rollout not found.");
  if (r.status !== "running") return fail(409, `The rollout is ${r.status}.`);
  await setPct(actor, r.flagKey, 0, false);
  const u = await prisma.releaseRollout.update({
    where: { id },
    data: {
      status: "halted",
      haltedReason: reason.trim(),
      updatedById: actor.id,
      updatedAt: new Date(),
    },
  });
  await append(actor.id, "ROLLOUT_HALTED", {
    releaseId: r.releaseId,
    detail: { flagKey: r.flagKey, reason },
  });
  return u;
}
export async function resume(actor: Actor, id: string) {
  mustManage(actor);
  const r = await prisma.releaseRollout.findUnique({ where: { id } });
  if (!r) return fail(404, "Rollout not found.");
  if (r.status !== "halted") return fail(409, "Only a halted rollout can be resumed.");
  const stages = r.stages as number[];
  await setPct(actor, r.flagKey, stages[0], true);
  const u = await prisma.releaseRollout.update({
    where: { id },
    data: {
      status: "running",
      currentStage: 0,
      haltedReason: null,
      updatedById: actor.id,
      updatedAt: new Date(),
    },
  });
  await append(actor.id, "ROLLOUT_RESUMED", {
    releaseId: r.releaseId,
    detail: { flagKey: r.flagKey },
  });
  return u;
}
export async function list(actor: Actor) {
  mustRead(actor);
  const rows = await prisma.releaseRollout.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
  return rows.map((r) => ({
    ...r,
    percentNow: r.status === "halted" ? 0 : (r.stages as number[])[r.currentStage],
    nextInMinutes:
      r.status === "running" && r.currentStage < (r.stages as number[]).length - 1
        ? Math.max(0, 30 - Math.floor((Date.now() - r.updatedAt.getTime()) / 60_000))
        : null,
  }));
}
