// A34 QUIZ013 — question pools: named groups of a unit's questions that a quiz's random rules can draw from (resolveQuizQuestions honours `poolId`).
import { prisma } from "./prisma.js";
import {
  poolShortfalls,
  validateBlueprint,
  validatePool,
  type BlueprintRule,
} from "./a34-quiz-rules.js";
import { audit, fail, teachingAssessment, teachingUnit } from "./a34-kit.js";

type Actor = { id: string; role: string };
const unitBank = async (unitId: string) =>
  new Set(
    (
      await prisma.question.findMany({
        where: { unitId, archivedAt: null },
        select: { id: true },
        take: 20_000,
      })
    ).map((q) => q.id),
  );
export async function createPool(
  unitId: string,
  input: { name: string; questionIds: string[] },
  actor: Actor,
) {
  await teachingUnit(actor, unitId);
  const bad = validatePool(input.name, input.questionIds, await unitBank(unitId));
  if (bad) fail(400, bad);
  if (
    await prisma.questionPool.findFirst({
      where: { unitId, name: input.name.trim() },
      select: { id: true },
    })
  )
    fail(409, "This unit already has a pool with that name.");
  const row = await prisma.questionPool.create({
    data: {
      unitId,
      name: input.name.trim(),
      questionIds: input.questionIds as unknown as object,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "QUESTION_POOL_CREATED", "QuestionPool", row.id, {
    unitId,
    size: input.questionIds.length,
  });
  return row;
}
export async function setPoolQuestions(poolId: string, questionIds: string[], actor: Actor) {
  const p = await prisma.questionPool.findUnique({ where: { id: poolId } });
  if (!p || p.archivedAt) return fail(404, "Pool not found.");
  await teachingUnit(actor, p.unitId);
  const bad = validatePool(p.name, questionIds, await unitBank(p.unitId));
  if (bad) fail(400, bad);
  const row = await prisma.questionPool.update({
    where: { id: poolId },
    data: { questionIds: questionIds as unknown as object },
  });
  await audit(actor.id, "QUESTION_POOL_UPDATED", "QuestionPool", poolId, {
    size: questionIds.length,
  });
  return row;
}
export async function archivePool(poolId: string, actor: Actor) {
  const p = await prisma.questionPool.findUnique({ where: { id: poolId } });
  if (!p) return fail(404, "Pool not found.");
  await teachingUnit(actor, p.unitId);
  const inUse = await prisma.assessment.findMany({
    where: { course: { unitId: p.unitId }, isDraft: false, randomRules: { not: undefined } },
    select: { id: true, title: true, randomRules: true },
    take: 500,
  });
  const using = inUse.filter(
    (a) =>
      Array.isArray(a.randomRules) &&
      (a.randomRules as BlueprintRule[]).some((r) => r.poolId === poolId),
  );
  if (using.length)
    fail(
      409,
      `Published quizzes still draw from this pool: ${using
        .slice(0, 3)
        .map((a) => a.title)
        .join(", ")}.`,
    );
  await prisma.questionPool.update({ where: { id: poolId }, data: { archivedAt: new Date() } });
  await audit(actor.id, "QUESTION_POOL_ARCHIVED", "QuestionPool", poolId);
  return { archived: true };
}
export async function listPools(unitId: string, actor: Actor) {
  await teachingUnit(actor, unitId);
  const rows = await prisma.questionPool.findMany({
    where: { unitId, archivedAt: null },
    orderBy: { name: "asc" },
    take: 200,
  });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    size: Array.isArray(r.questionIds) ? r.questionIds.length : 0,
    createdAt: r.createdAt,
  }));
}
/** Dry run of an assessment's pool-aware draw rules against the current bank: shows shortfalls before students see a short quiz. */
export async function checkDrawRules(assessmentId: string, actor: Actor) {
  const a = await teachingAssessment(actor, assessmentId);
  const rules = validateBlueprint(a.randomRules).clean;
  if (!rules.length) return { rules: 0, shortfalls: [] };
  const poolIds = [...new Set(rules.map((r) => r.poolId).filter((x): x is string => !!x))];
  const pools = new Map(
    (
      await prisma.questionPool.findMany({
        where: { id: { in: poolIds }, unitId: a.course.unitId, archivedAt: null },
      })
    ).map((p) => [p.id, new Set(Array.isArray(p.questionIds) ? (p.questionIds as string[]) : [])]),
  );
  const qs = await prisma.question.findMany({
    where: {
      unitId: a.course.unitId,
      archivedAt: null,
      ...(a.type !== "FORMATIVE_QUIZ" ? { approvedById: { not: null } } : {}),
    },
    select: { id: true, topic: true, difficulty: true },
    take: 20_000,
  });
  return { rules: rules.length, shortfalls: poolShortfalls(rules, pools, qs) };
}
