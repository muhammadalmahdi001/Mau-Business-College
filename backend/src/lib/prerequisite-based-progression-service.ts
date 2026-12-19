// A42 PATH002 — prerequisite-based progression. A path step can require other units on the path to be completed first. Setting prerequisites is checked for loops; a learner's view lists, for each locked step, exactly which prerequisite is missing.
import { prisma } from "./prisma.js";
import { loadPath, stepFacts, myFacts, titles } from "./a42-path-core.js";
import { pathState, prerequisiteCycle, ruleProblem } from "./a42-path-rules.js";
import { fail, audit, mustManagePath, type Actor } from "./a42-kit.js";
import { upsertRule } from "./path-rule-store.js";
export async function setPrerequisites(actor: Actor, stepId: string, unitIds: string[]) {
  mustManagePath(actor);
  const step = await prisma.learningPathStep.findUnique({ where: { id: stepId } });
  if (!step) return fail(404, "Step not found.");
  const p = await loadPath(step.pathId);
  const bad = ruleProblem(
    { prerequisiteUnitIds: unitIds },
    p.steps.map((s) => s.unitId),
    step.unitId,
  );
  if (bad) return fail(400, bad);
  const next = stepFacts(p).map((s) => ({
    unitId: s.unitId,
    prerequisiteUnitIds: s.id === stepId ? unitIds : (s.rule?.prerequisiteUnitIds ?? []),
  }));
  const loop = prerequisiteCycle(next);
  if (loop) return fail(409, `That would create a loop: ${loop.map(titles(p)).join(" → ")}.`);
  await upsertRule(actor, p, stepId, { prerequisiteUnitIds: unitIds });
  await audit(actor.id, "path.prerequisites.set", "LearningPathStep", stepId, { unitIds });
  return { stepId, prerequisiteUnitIds: unitIds };
}
export async function mine(actor: Actor, pathId: string) {
  const p = await loadPath(pathId);
  const { facts } = await myFacts(actor, p);
  const s = pathState(stepFacts(p), facts, titles(p));
  return {
    pathId,
    title: p.title,
    steps: s.steps.map((x) => ({
      ...x,
      prerequisiteBlocks: x.blockedBy.filter((b) => b.code === "prerequisite").map((b) => b.detail),
    })),
  };
}
