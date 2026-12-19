// A42 PATH008 — score-based unlocking. A step opens only when the learner's best score in a named unit reaches a minimum; the learner is told the score needed and the score they have.
import { loadPath, stepFacts, myFacts, titles } from "./a42-path-core.js";
import { pathState } from "./a42-path-rules.js";
import { mustManagePath, type Actor } from "./a42-kit.js";
import { upsertRule } from "./path-rule-store.js";
export async function setGate(
  actor: Actor,
  pathId: string,
  stepId: string,
  minScore: number | null,
  scoreUnitId: string | null,
) {
  mustManagePath(actor);
  const p = await loadPath(pathId);
  if (scoreUnitId && !p.steps.some((s) => s.unitId === scoreUnitId))
    return (await import("./a42-kit.js")).fail(400, "The score unit must be on this path.");
  return upsertRule(
    actor,
    p,
    stepId,
    { minScore, scoreUnitId: minScore == null ? null : scoreUnitId },
    "Score gate changed",
  );
}
export async function mine(actor: Actor, pathId: string) {
  const p = await loadPath(pathId);
  const { facts } = await myFacts(actor, p);
  const s = pathState(stepFacts(p), facts, titles(p));
  return s.steps
    .filter((x) => x.reasons.some((r) => r.code === "score"))
    .map((x) => ({
      stepId: x.stepId,
      unit: titles(p)(x.unitId),
      status: x.status,
      gates: x.reasons
        .filter((r) => r.code === "score")
        .map((r) => ({ met: r.met, detail: r.detail })),
    }));
}
