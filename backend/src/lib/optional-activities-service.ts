// A42 PATH004 — optional activities. Mark any step as optional (it can be taken, never blocks completion, and never counts against progress). Learners see optional and mandatory work separately.
import { prisma } from "./prisma.js";
import { loadPath, stepFacts, myFacts, titles } from "./a42-path-core.js";
import { pathState } from "./a42-path-rules.js";
import { fail, mustManagePath, type Actor } from "./a42-kit.js";
import { upsertRule } from "./path-rule-store.js";
export async function setOptional(actor: Actor, stepId: string, optional: boolean) {
  mustManagePath(actor);
  const s = await prisma.learningPathStep.findUnique({ where: { id: stepId } });
  if (!s) return fail(404, "Step not found.");
  const p = await loadPath(s.pathId);
  const mandatoryLeft = p.steps.filter((x) => x.id !== stepId && !x.isOptional).length;
  if (optional && mandatoryLeft === 0)
    return fail(409, "A path needs at least one mandatory step.");
  await upsertRule(
    actor,
    p,
    stepId,
    { mandatory: !optional },
    optional ? "Step made optional" : "Step made mandatory",
  );
  return { stepId, optional };
}
export async function mine(actor: Actor, pathId: string) {
  const p = await loadPath(pathId);
  const { facts } = await myFacts(actor, p);
  const s = pathState(stepFacts(p), facts, titles(p));
  const row = (x: (typeof s.steps)[number]) => ({
    stepId: x.stepId,
    unit: titles(p)(x.unitId),
    status: x.status,
  });
  return {
    optional: s.steps.filter((x) => !x.mandatory).map(row),
    optionalDone: s.optionalDone,
    optionalTotal: s.optionalTotal,
    note: "Optional activities never block completion of the path.",
  };
}
