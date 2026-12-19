// A46 AI029 — AI-assisted distractor generation: wrong answers for a multiple-choice question that are plausible, distinct, not "all/none of the above", not nearly the right answer, and not a giveaway by length; an assessor approves before they are added to the question.
import * as K from "./a46-ai-kit.js";
import { distractorPrompt, parseDistractors } from "./a46-ai-rules.js";

export async function generate(
  actor: K.Actor,
  courseId: string,
  i: { questionId?: string; stem?: string; correct?: string; count?: number; lessonIds?: string[] },
  ask?: K.Ask,
) {
  let stem = (i.stem ?? "").trim(),
    correct = (i.correct ?? "").trim();
  if (i.questionId) {
    const q = await K.prisma.question.findUnique({
      where: { id: i.questionId },
      select: { prompt: true, correctAnswer: true, type: true },
    });
    if (!q) return K.fail(404, "Question not found.");
    if (q.type !== "mcq") return K.fail(400, "Only multiple-choice questions have wrong answers.");
    stem = stem || q.prompt;
    correct = correct || (q.correctAnswer ?? "");
  }
  if (stem.length < 8 || !correct) return K.fail(400, "Give the question and its correct answer.");
  const n = K.bounded(i.count, 3, 2, 5);
  return K.runGenerator<string[]>({
    actor,
    code: "AI029",
    courseId,
    kind: "assessment",
    contentType: "distractors",
    title: `Wrong answers: ${stem.slice(0, 60)}`,
    topic: stem,
    lessonIds: i.lessonIds,
    ask,
    feature: "generate-quiz-questions",
    build: (g) => distractorPrompt(stem, correct, n, g.sources),
    parse: (t) => parseDistractors(t, correct, n),
    draftOf: (d) => ({ questionId: i.questionId ?? null, stem, correct, distractors: d }),
  });
}
