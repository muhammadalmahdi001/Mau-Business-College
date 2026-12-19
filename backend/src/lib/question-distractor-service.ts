// A33 QBN020 — distractor analysis: how often each wrong option is chosen by strong and weak candidates; flags options nobody picks, options that attract strong candidates, and a key that strong candidates avoid (possible mis-key).
import { distractors } from "./a33-qbn-rules.js";
import { fail, itemData, questionOf } from "./a33-kit.js";

export async function distractorAnalysis(questionId: string) {
  const q = await questionOf(questionId);
  if (q.type !== "mcq" || !q.correctAnswer)
    return fail(409, "Distractor analysis applies to multiple-choice questions with a key.");
  const rows = await itemData(questionId);
  return {
    questionId,
    sat: rows.length,
    options: distractors(
      q.options,
      q.correctAnswer,
      rows.map((r) => ({ answer: r.answer, total: r.total })),
    ),
  };
}
