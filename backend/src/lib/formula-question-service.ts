// A34 QUIZ032 — formula-based questions: authoring with a dry run, plus a per-learner "what did this learner see" lookup for disputes.
import { prisma } from "./prisma.js";
import {
  drawFormulaVars,
  evalFormula,
  instantiateFormula,
  validateFormulaConfig,
  type FormulaConfig,
} from "./a34-quiz-rules.js";
import { audit, fail, teachingUnit } from "./a34-kit.js";

type Actor = { id: string; role: string };
export async function createFormulaQuestion(
  unitId: string,
  input: {
    prompt: string;
    marks: number;
    difficulty?: string;
    topic?: string | null;
    formula: FormulaConfig;
    explanation?: string | null;
  },
  actor: Actor,
) {
  await teachingUnit(actor, unitId);
  const bad = validateFormulaConfig(input.formula, input.prompt);
  if (bad) fail(400, bad);
  const f = input.formula;
  const q = await prisma.question.create({
    data: {
      unitId,
      type: "formula",
      prompt: input.prompt.trim(),
      options: [],
      correctAnswer: null,
      marks: input.marks,
      difficulty: input.difficulty ?? "medium",
      topic: input.topic ?? null,
      explanation: input.explanation ?? null,
      createdById: actor.id,
      config: {
        formula: {
          expr: f.expr.trim(),
          vars: f.vars,
          tolerance: f.tolerance ?? 0,
          toleranceType: f.toleranceType ?? "abs",
          unit: f.unit?.trim() || undefined,
          decimals: f.decimals,
        },
      } as unknown as object,
    },
  });
  await audit(actor.id, "FORMULA_QUESTION_CREATED", "Question", q.id, {
    vars: Object.keys(f.vars).length,
  });
  return q;
}
/** Authoring dry run (nothing saved): checks the formula and shows a few learners' versions with their answers. */
export function previewFormula(input: {
  prompt: string;
  formula: FormulaConfig;
  samples?: number;
}) {
  const bad = validateFormulaConfig(input.formula, input.prompt);
  if (bad) fail(400, bad);
  const n = Math.min(10, Math.max(1, input.samples ?? 3));
  return {
    samples: Array.from({ length: n }, (_, i) => {
      const r = instantiateFormula(input.formula, input.prompt, `preview:${i}`);
      return { prompt: r.prompt, vars: r.vars, answer: r.answer };
    }),
  };
}
/** Evaluate an expression with given values (for authors checking their own working). */
export function evaluateOnce(expr: string, vars: Record<string, number>) {
  try {
    return { value: evalFormula(expr, vars) };
  } catch (e) {
    return fail(400, (e as Error).message);
  }
}
/** For a dispute: the exact numbers one learner was served and the key that was applied to them. */
export async function versionServedTo(questionId: string, studentUserId: string, actor: Actor) {
  const q = await prisma.question.findUnique({ where: { id: questionId } });
  if (!q || q.type !== "formula") return fail(404, "Formula question not found.");
  await teachingUnit(actor, q.unitId);
  const f = (q.config as { formula?: FormulaConfig } | null)?.formula;
  if (!f) return fail(409, "This question has no formula.");
  const r = instantiateFormula(f, q.prompt, `${q.id}:${studentUserId}`);
  return {
    studentUserId,
    vars: drawFormulaVars(f.vars, `${q.id}:${studentUserId}`),
    prompt: r.prompt,
    expectedAnswer: r.answer,
    tolerance: f.tolerance ?? 0,
    toleranceType: f.toleranceType ?? "abs",
  };
}
