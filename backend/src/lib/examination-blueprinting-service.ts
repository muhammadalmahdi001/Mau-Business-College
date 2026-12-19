// A46 AI044 — AI-assisted examination blueprinting: from a course's learning outcomes, the accepted Bloom and difficulty classification of its bank and the mix the examiner wants, works out how many questions each outcome and level needs (largest-remainder, so the total is exact), reports shortages in the bank, and queues the blueprint for an assessor's approval.
import * as K from "./a46-ai-kit.js";
import { buildBlueprint, blueprintProblem, type BankCount } from "./a46-ai2-rules.js";

export async function propose(
  actor: K.Actor,
  courseId: string,
  i: {
    title?: string;
    totalQuestions: number;
    totalMarks: number;
    bloomMix?: Record<string, number>;
    difficultyMix?: Record<string, number>;
    outcomeWeights?: Record<string, number>;
  },
) {
  await K.mustTeachCourse(actor, courseId);
  const unitId = await K.kb(courseId);
  const outcomes = await K.prisma.learningOutcome.findMany({
    where: { unitId },
    select: { id: true, code: true },
    take: 100,
  });
  const bloomMix = i.bloomMix ?? { remember: 2, understand: 3, apply: 3, analyze: 2, evaluate: 1 },
    difficultyMix = i.difficultyMix ?? { easy: 3, medium: 5, hard: 2 };
  const input = {
    totalQuestions: i.totalQuestions,
    totalMarks: i.totalMarks,
    outcomes: outcomes.map((o) => ({
      outcomeId: o.id,
      code: o.code,
      weight: i.outcomeWeights?.[o.id] ?? 1,
    })),
    bloomMix,
    difficultyMix,
  };
  const bad = blueprintProblem(input);
  if (bad) return K.fail(400, bad);
  const qs = await K.prisma.question.findMany({
    where: {
      unitId,
      archivedAt: null,
      approvedById: { not: null },
      learningOutcomeId: { not: null },
    },
    select: { id: true, learningOutcomeId: true, difficulty: true, prompt: true },
    take: 5000,
  });
  const cls = new Map(
    (
      await K.prisma.a46QuestionClass.findMany({
        where: { questionId: { in: qs.map((q) => q.id) }, status: "accepted" },
        select: { questionId: true, bloom: true },
      })
    ).map((c) => [c.questionId, c.bloom]),
  );
  const { bloomOf } = await import("./a46-ai-rules.js");
  const tally = new Map<string, BankCount>();
  for (const q of qs) {
    const bloom = cls.get(q.id) ?? bloomOf(q.prompt) ?? "understand";
    const k = `${q.learningOutcomeId}|${bloom}|${q.difficulty}`;
    const t = tally.get(k) ?? {
      outcomeId: q.learningOutcomeId!,
      bloom,
      difficulty: q.difficulty,
      available: 0,
    };
    t.available++;
    tally.set(k, t);
  }
  const bp = buildBlueprint({ ...input, bank: [...tally.values()] });
  const ap = await K.submitDraft(actor, {
    kind: "assessment",
    code: "AI044",
    contentType: "blueprint",
    courseId,
    title: i.title ?? `Blueprint: ${i.totalQuestions} questions`,
    draft: {
      ...bp,
      request: {
        totalQuestions: i.totalQuestions,
        totalMarks: i.totalMarks,
        bloomMix,
        difficultyMix,
      },
    },
  });
  return {
    approvalId: ap.id,
    ...bp,
    message: bp.ok
      ? "Blueprint saved for approval."
      : "Saved, but the bank has shortages; it cannot be approved until they are filled or the mix changes.",
  };
}
