// A42 PATH009 — competency-based progression. A step opens when the learner has reached a minimum level in named competencies (from verified competency records), instead of or as well as passing a unit.
import { prisma } from "./prisma.js";
import { loadPath, stepFacts, myFacts, titles } from "./a42-path-core.js";
import { pathState, COMPETENCY_RANK } from "./a42-path-rules.js";
import { fail, mustManagePath, type Actor } from "./a42-kit.js";
import { upsertRule } from "./path-rule-store.js";
export async function setGate(
  actor: Actor,
  pathId: string,
  stepId: string,
  competencyIds: string[],
  minLevel = "competent",
) {
  mustManagePath(actor);
  if (!(minLevel in COMPETENCY_RANK))
    return fail(400, `Levels: ${Object.keys(COMPETENCY_RANK).join(", ")}.`);
  const found = await prisma.competency.count({ where: { id: { in: competencyIds } } });
  if (found !== competencyIds.length) return fail(404, "One of those competencies does not exist.");
  return upsertRule(
    actor,
    await loadPath(pathId),
    stepId,
    { competencyIds, minCompetencyLevel: minLevel },
    "Competency gate changed",
  );
}
export async function mine(actor: Actor, pathId: string) {
  const p = await loadPath(pathId);
  const { facts } = await myFacts(actor, p);
  const s = pathState(stepFacts(p), facts, titles(p));
  return s.steps
    .filter((x) => x.reasons.some((r) => r.code === "competency"))
    .map((x) => ({
      stepId: x.stepId,
      unit: titles(p)(x.unitId),
      status: x.status,
      competencies: x.reasons
        .filter((r) => r.code === "competency")
        .map((r) => ({ met: r.met, detail: r.detail })),
    }));
}
