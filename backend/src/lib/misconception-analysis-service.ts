// A34 QUIZ050 — misconception analysis: distractors carry a "misconception" tag in the question; this counts which misconceptions learners actually picked.
import { prisma } from "./prisma.js";
import { misconceptionTally, validateMisconceptions } from "./a34-quiz-rules.js";
import type { QuestionConfig } from "./quiz-engine.js";
import { audit, fail, teachingAssessment, teachingUnit } from "./a34-kit.js";

type Actor = { id: string; role: string };
const correctOf = (q: { type: string; correctAnswer: string | null; config: unknown }) =>
  q.type === "mcq_multi"
    ? ((q.config as QuestionConfig | null)?.correct ?? [])
    : q.correctAnswer
      ? [q.correctAnswer]
      : [];
export async function tagMisconceptions(
  questionId: string,
  tags: Record<string, string>,
  actor: Actor,
) {
  const q = await prisma.question.findUnique({ where: { id: questionId } });
  if (!q) return fail(404, "Question not found.");
  await teachingUnit(actor, q.unitId);
  if (q.type !== "mcq" && q.type !== "mcq_multi")
    fail(409, "Only multiple-choice questions can carry misconception tags.");
  const bad = validateMisconceptions(tags, q.options);
  if (bad) fail(400, bad);
  const correct = new Set(correctOf(q).map((c) => c.trim().toLowerCase()));
  if (Object.keys(tags).some((o) => correct.has(o.trim().toLowerCase())))
    fail(400, "A correct answer can't be tagged as a misconception.");
  if (await prisma.submission.count({ where: { questionResponses: { some: { questionId } } } }))
    fail(
      409,
      "Learners have already answered this question; tag a new version instead so past results stay comparable.",
    );
  const cfg = { ...((q.config as object | null) ?? {}), misconceptions: tags };
  await prisma.question.update({
    where: { id: questionId },
    data: { config: cfg as object, version: { increment: 1 }, updatedAt: new Date() },
  });
  await audit(actor.id, "QUESTION_MISCONCEPTIONS_TAGGED", "Question", questionId, {
    tags: Object.keys(tags).length,
  });
  return { questionId, tagged: Object.keys(tags).length };
}
async function tallyFor(questionIds: string[]) {
  const qs = await prisma.question.findMany({
    where: { id: { in: questionIds }, type: { in: ["mcq", "mcq_multi"] } },
  });
  const picks = await prisma.questionResponse.findMany({
    where: { questionId: { in: qs.map((q) => q.id) } },
    select: { questionId: true, answerGiven: true },
    take: 100_000,
  });
  const t = misconceptionTally(
    qs.map((q) => ({
      id: q.id,
      type: q.type,
      correct: correctOf(q),
      misconceptions: ((q.config as QuestionConfig | null)?.misconceptions ?? {}) as Record<
        string,
        string
      >,
    })),
    picks.map((p) => ({ questionId: p.questionId, answer: p.answerGiven })),
  );
  return {
    ...t,
    questionsAnalysed: qs.length,
    questionsWithTags: qs.filter(
      (q) => Object.keys((q.config as QuestionConfig | null)?.misconceptions ?? {}).length > 0,
    ).length,
  };
}
export async function misconceptionsForAssessment(assessmentId: string, actor: Actor) {
  const a = await teachingAssessment(actor, assessmentId);
  const links = await prisma.assessmentQuestion.findMany({
    where: { assessmentId },
    select: { questionId: true },
  });
  return { assessmentId, title: a.title, ...(await tallyFor(links.map((l) => l.questionId))) };
}
export async function misconceptionsForUnit(unitId: string, actor: Actor) {
  await teachingUnit(actor, unitId);
  return {
    unitId,
    ...(await tallyFor(
      (
        await prisma.question.findMany({
          where: { unitId, archivedAt: null },
          select: { id: true },
          take: 5000,
        })
      ).map((q) => q.id),
    )),
  };
}
