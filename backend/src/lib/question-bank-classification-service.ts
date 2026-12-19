// A46 AI043 — AI-assisted question-bank classification: suggests each question's Bloom level, difficulty and topic from its wording, marks and type (verb detection first), with a confidence; a trainer accepts or corrects, and accepted values are written to the question so blueprints and adaptive practice can use them.
import * as K from "./a46-ai-kit.js";
import { classifyQuestion } from "./a46-ai2-rules.js";
import { BLOOM_ORDER } from "./a46-ai-rules.js";

export async function classify(
  actor: K.Actor,
  courseId: string,
  i: { questionIds?: string[]; onlyUnclassified?: boolean } = {},
) {
  await K.mustTeachCourse(actor, courseId);
  const unitId = await K.kb(courseId);
  const done =
    i.onlyUnclassified === false
      ? new Set<string>()
      : new Set(
          (
            await K.prisma.a46QuestionClass
              .findMany({ select: { questionId: true } })
              .catch(() => [])
          ).map((x) => x.questionId),
        );
  const qs = await K.prisma.question.findMany({
    where: {
      unitId,
      archivedAt: null,
      ...(i.questionIds?.length ? { id: { in: i.questionIds } } : {}),
    },
    select: {
      id: true,
      type: true,
      prompt: true,
      options: true,
      correctAnswer: true,
      marks: true,
      topic: true,
      tags: true,
    },
    take: 1000,
  });
  const vocab = [...new Set(qs.flatMap((q) => [q.topic ?? "", ...q.tags]).filter(Boolean))];
  let n = 0;
  for (const q of qs) {
    if (done.has(q.id)) continue;
    const c = classifyQuestion(
      {
        type: q.type,
        prompt: q.prompt,
        options: q.options,
        correct: q.correctAnswer,
        marks: q.marks,
      },
      vocab,
    );
    await K.prisma.a46QuestionClass.upsert({
      where: { questionId: q.id },
      create: {
        questionId: q.id,
        bloom: c.bloom,
        difficulty: c.difficulty,
        topic: c.topic,
        confidence: c.confidence,
      },
      update: {
        bloom: c.bloom,
        difficulty: c.difficulty,
        topic: c.topic,
        confidence: c.confidence,
        status: "suggested",
        decidedById: null,
      },
    });
    n++;
  }
  return { classified: n, total: qs.length };
}
export async function pending(actor: K.Actor, courseId: string) {
  await K.mustTeachCourse(actor, courseId);
  const unitId = await K.kb(courseId);
  const ids = (
    await K.prisma.question.findMany({
      where: { unitId, archivedAt: null },
      select: { id: true },
      take: 3000,
    })
  ).map((q) => q.id);
  return K.prisma.a46QuestionClass.findMany({
    where: { questionId: { in: ids }, status: "suggested" },
    orderBy: { confidence: "asc" },
    take: 300,
  });
}
export async function decide(
  actor: K.Actor,
  courseId: string,
  questionId: string,
  i: { accept: boolean; bloom?: string; difficulty?: string; topic?: string },
) {
  await K.mustTeachCourse(actor, courseId);
  const c = await K.prisma.a46QuestionClass.findUnique({ where: { questionId } });
  const q = await K.prisma.question.findUnique({
    where: { id: questionId },
    select: { unitId: true },
  });
  if (!c || !q || q.unitId !== (await K.kb(courseId)))
    return K.fail(404, "Classification not found.");
  const bloom = i.bloom ?? c.bloom,
    difficulty = i.difficulty ?? c.difficulty;
  if (!(BLOOM_ORDER as readonly string[]).includes(bloom))
    return K.fail(400, "Unknown Bloom level.");
  if (!["easy", "medium", "hard"].includes(difficulty))
    return K.fail(400, "Difficulty is easy, medium or hard.");
  if (!i.accept)
    return K.prisma.a46QuestionClass.update({
      where: { questionId },
      data: { status: "rejected", decidedById: actor.id },
    });
  const row = await K.prisma.a46QuestionClass.update({
    where: { questionId },
    data: {
      bloom,
      difficulty,
      topic: i.topic ?? c.topic,
      status: "accepted",
      source: i.bloom || i.difficulty ? "human" : c.source,
      decidedById: actor.id,
    },
  });
  await K.prisma.question.update({
    where: { id: questionId },
    data: { difficulty, ...(row.topic ? { topic: row.topic } : {}) },
  });
  return row;
}
