// A6b (CMP003, CMP012) — learning-outcome management and outcome-to-question mapping, scoped to people who teach the unit.
import { prisma } from "./prisma.js";
import { outcomeCodeProblem, questionMapProblem } from "./curriculum-coverage.js";
import { CurriculumError, taughtUnitIds } from "./curriculum-coverage-db.js";

type Actor = { id: string; role: string };
const OVERSIGHT = [
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "QA_OFFICER",
  "EXAMINATION_OFFICER",
  "SUPER_ADMIN",
];
const EDITORS = ["PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "SUPER_ADMIN"];

/** Trainers act only on units they teach; oversight roles on any. `write` additionally excludes read-only oversight roles. */
export async function assertUnitAccess(actor: Actor, unitId: string, write: boolean) {
  if (write ? EDITORS.includes(actor.role) : OVERSIGHT.includes(actor.role)) return;
  if (actor.role === "TRAINER" && (await taughtUnitIds(actor.id)).has(unitId)) return;
  throw new CurriculumError("You don't teach this unit.", 403, "NOT_YOUR_UNIT");
}

const audit = (userId: string, action: string, entityId: string, metadata?: object) =>
  prisma.auditLog.create({
    data: { userId, action, entityType: "LearningOutcome", entityId, metadata },
  });

export async function createOutcome(
  actor: Actor,
  unitId: string,
  input: { code: string; description: string; level: string },
) {
  const unit = await prisma.unit.findUnique({ where: { id: unitId }, select: { id: true } });
  if (!unit) throw new CurriculumError("Unit not found.", 404);
  await assertUnitAccess(actor, unitId, true);
  const siblings = await prisma.learningOutcome.findMany({
    where: { unitId },
    select: { code: true },
  });
  const problem = outcomeCodeProblem(
    input.code,
    siblings.map((s) => s.code),
  );
  if (problem) throw new CurriculumError(problem, 409, "DUPLICATE");
  const o = await prisma.learningOutcome.create({
    data: {
      unitId,
      code: input.code.trim().toUpperCase(),
      description: input.description.trim(),
      level: input.level,
    },
  });
  await audit(actor.id, "LEARNING_OUTCOME_CREATED", o.id, { unitId });
  return o;
}

export async function listOutcomes(actor: Actor, unitId: string) {
  await assertUnitAccess(actor, unitId, false).catch(async (e) => {
    // students and other readers may see the outcomes of a unit they are enrolled in
    const student = await prisma.student.findUnique({
      where: { userId: actor.id },
      select: { id: true },
    });
    const enrolled = student
      ? await prisma.enrollment.count({
          where: { studentId: student.id, unitId, status: { not: "withdrawn" } },
        })
      : 0;
    if (!enrolled) throw e;
  });
  return prisma.learningOutcome.findMany({
    where: { unitId },
    orderBy: { code: "asc" },
    include: { _count: { select: { questions: true } } },
  });
}

export async function updateOutcome(
  actor: Actor,
  id: string,
  input: { code?: string; description?: string; level?: string },
) {
  const o = await prisma.learningOutcome.findUnique({ where: { id } });
  if (!o) throw new CurriculumError("Learning outcome not found.", 404);
  await assertUnitAccess(actor, o.unitId, true);
  if (input.code !== undefined) {
    const siblings = await prisma.learningOutcome.findMany({
      where: { unitId: o.unitId, id: { not: id } },
      select: { code: true },
    });
    const problem = outcomeCodeProblem(
      input.code,
      siblings.map((s) => s.code),
    );
    if (problem) throw new CurriculumError(problem, 409, "DUPLICATE");
  }
  const updated = await prisma.learningOutcome.update({
    where: { id },
    data: {
      ...(input.code !== undefined && { code: input.code.trim().toUpperCase() }),
      ...(input.description !== undefined && { description: input.description.trim() }),
      ...(input.level !== undefined && { level: input.level }),
    },
  });
  await audit(actor.id, "LEARNING_OUTCOME_UPDATED", id, { fields: Object.keys(input) });
  return updated;
}

export async function deleteOutcome(actor: Actor, id: string) {
  const o = await prisma.learningOutcome.findUnique({
    where: { id },
    include: { _count: { select: { questions: true } } },
  });
  if (!o) throw new CurriculumError("Learning outcome not found.", 404);
  await assertUnitAccess(actor, o.unitId, true);
  await prisma.learningOutcome.delete({ where: { id } }); // questions are un-mapped (SetNull), never deleted
  await audit(actor.id, "LEARNING_OUTCOME_DELETED", id, {
    code: o.code,
    unmappedQuestions: o._count.questions,
  });
  return { unmappedQuestions: o._count.questions };
}

export async function mapQuestion(actor: Actor, questionId: string, outcomeId: string | null) {
  const question = await prisma.question.findUnique({
    where: { id: questionId },
    select: { id: true, unitId: true },
  });
  if (!question) throw new CurriculumError("Question not found.", 404);
  await assertUnitAccess(actor, question.unitId, true);
  let outcomeUnit: string | null = null;
  if (outcomeId) {
    const outcome = await prisma.learningOutcome.findUnique({
      where: { id: outcomeId },
      select: { unitId: true },
    });
    if (!outcome) throw new CurriculumError("Learning outcome not found.", 404);
    outcomeUnit = outcome.unitId;
  }
  const problem = questionMapProblem(question.unitId, outcomeUnit);
  if (problem) throw new CurriculumError(problem, 400, "UNIT_MISMATCH");
  const updated = await prisma.question.update({
    where: { id: questionId },
    data: { learningOutcomeId: outcomeId },
    include: { learningOutcome: true },
  });
  await audit(
    actor.id,
    outcomeId ? "QUESTION_MAPPED_TO_OUTCOME" : "QUESTION_UNMAPPED_FROM_OUTCOME",
    questionId,
    { outcomeId },
  );
  return updated;
}

export async function questionsForOutcome(actor: Actor, outcomeId: string) {
  const o = await prisma.learningOutcome.findUnique({
    where: { id: outcomeId },
    select: { unitId: true },
  });
  if (!o) throw new CurriculumError("Learning outcome not found.", 404);
  await assertUnitAccess(actor, o.unitId, false); // questions carry their answer keys, so staff only
  return prisma.question.findMany({
    where: { learningOutcomeId: outcomeId },
    select: { id: true, type: true, prompt: true, marks: true, difficulty: true, topic: true },
  });
}
