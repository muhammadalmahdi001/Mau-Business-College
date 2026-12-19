// A36 LIB045 — resource-to-learning-outcome mapping. A trainer links library resources to the learning outcomes of a unit they teach (core or supporting); coverage shows which outcomes have no resource or no core resource; learners see the resources behind an outcome.
import { prisma } from "./prisma.js";
import { audit, fail, teachingUnit } from "./a35-kit.js";
import { outcomeCoverage, strengthProblem } from "./a36-lib-rules.js";
import { resourceOf, type Actor } from "./library-policy-core.js";
const outcomeOf = async (id: string) =>
  (await prisma.learningOutcome.findUnique({ where: { id } })) ??
  fail(404, "Learning outcome not found.");
export async function mapResource(
  actor: Actor,
  resourceId: string,
  outcomeId: string,
  strength = "supporting",
) {
  const o = await outcomeOf(outcomeId);
  await teachingUnit(actor, o.unitId);
  await resourceOf(resourceId);
  const bad = strengthProblem(strength);
  if (bad) return fail(400, bad);
  const row = await prisma.resourceOutcomeMap.upsert({
    where: { resourceId_outcomeId: { resourceId, outcomeId } },
    create: { resourceId, outcomeId, strength, mappedById: actor.id },
    update: { strength, mappedById: actor.id },
  });
  await audit(actor.id, "RESOURCE_OUTCOME_MAPPED", "LearningOutcome", outcomeId, {
    resourceId,
    strength,
  });
  return row;
}
export async function unmapResource(actor: Actor, resourceId: string, outcomeId: string) {
  const o = await outcomeOf(outcomeId);
  await teachingUnit(actor, o.unitId);
  const r = await prisma.resourceOutcomeMap.deleteMany({ where: { resourceId, outcomeId } });
  return { removed: r.count };
}
export async function unitCoverage(actor: Actor, unitId: string) {
  await teachingUnit(actor, unitId);
  const outs = await prisma.learningOutcome.findMany({
    where: { unitId },
    select: { id: true, code: true, description: true },
  });
  const maps = await prisma.resourceOutcomeMap.findMany({
    where: { outcomeId: { in: outs.map((o) => o.id) } },
  });
  const cov = outcomeCoverage(
    outs.map((o) => o.id),
    maps,
  );
  return outs.map((o) => ({ ...o, ...cov.find((c) => c.outcomeId === o.id)! }));
}
export async function resourcesForOutcome(outcomeId: string) {
  await outcomeOf(outcomeId);
  const maps = await prisma.resourceOutcomeMap.findMany({ where: { outcomeId }, take: 100 });
  const res = new Map(
    (
      await prisma.libraryResource.findMany({
        where: { id: { in: maps.map((m) => m.resourceId) } },
        select: { id: true, title: true, type: true },
      })
    ).map((r) => [r.id, r]),
  );
  return maps
    .map((m) => ({ ...res.get(m.resourceId), strength: m.strength }))
    .filter((r) => r.title);
}
export async function outcomesForResource(resourceId: string) {
  await resourceOf(resourceId);
  const maps = await prisma.resourceOutcomeMap.findMany({ where: { resourceId } });
  return prisma.learningOutcome.findMany({
    where: { id: { in: maps.map((m) => m.outcomeId) } },
    select: { id: true, code: true, description: true, unitId: true },
  });
}
