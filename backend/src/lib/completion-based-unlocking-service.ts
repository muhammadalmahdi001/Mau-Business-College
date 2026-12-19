// A42 PATH007 — completion-based unlocking. A step can require the previous mandatory steps to be completed (or credited by RPL) before it opens; unlocking happens as soon as the last required unit is completed.
import { loadPath, stepFacts, myFacts, titles } from "./a42-path-core.js";
import { pathState } from "./a42-path-rules.js";
import { audit, mustManagePath, type Actor } from "./a42-kit.js";
import { upsertRule } from "./path-rule-store.js";
export async function setRule(
  actor: Actor,
  pathId: string,
  stepId: string,
  o: { mode?: "free" | "sequential"; requirePreviousComplete?: boolean },
) {
  mustManagePath(actor);
  const p = await loadPath(pathId);
  const r = await upsertRule(
    actor,
    p,
    stepId,
    {
      ...(o.mode ? { mode: o.mode } : {}),
      ...(o.requirePreviousComplete !== undefined
        ? { requirePreviousComplete: o.requirePreviousComplete }
        : {}),
    },
    "Completion rule changed",
  );
  await audit(actor.id, "path.completion-rule.set", "LearningPathStep", stepId, o);
  return r;
}
export async function mine(actor: Actor, pathId: string) {
  const p = await loadPath(pathId);
  const { facts } = await myFacts(actor, p);
  const s = pathState(stepFacts(p), facts, titles(p));
  return {
    available: s.steps
      .filter((x) => x.status === "available")
      .map((x) => ({ stepId: x.stepId, unit: titles(p)(x.unitId) })),
    locked: s.steps
      .filter(
        (x) =>
          x.status === "locked" &&
          x.blockedBy.some((b) => b.code === "sequence" || b.code === "completion"),
      )
      .map((x) => ({
        stepId: x.stepId,
        unit: titles(p)(x.unitId),
        waitingFor: x.blockedBy
          .filter((b) => b.code === "sequence" || b.code === "completion")
          .map((b) => b.detail),
      })),
    next: s.nextStepId,
  };
}
