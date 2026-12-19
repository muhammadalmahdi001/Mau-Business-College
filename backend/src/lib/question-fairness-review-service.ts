// A33 QBN021 — question fairness review: a reviewer answers a fixed checklist; any failed item makes the outcome "concerns" and needs an explanation; the latest outcome is visible on the question.
import { prisma } from "./prisma.js";
import { qualityReviewProblem } from "./a33-qbn-rules.js";
import { audit, fail, notify, questionOf } from "./a33-kit.js";

export async function recordFairnessReview(
  questionId: string,
  input: { checklist: Record<string, boolean>; note?: string | null },
  reviewerId: string,
) {
  const q = await questionOf(questionId);
  if (q.createdById === reviewerId) fail(409, "The author cannot review their own question.");
  const r = qualityReviewProblem({
    kind: "fairness",
    checklist: input.checklist,
    note: input.note ?? null,
  });
  if (r.problem) fail(400, r.problem);
  const row = await prisma.questionQualityReview.create({
    data: {
      questionId,
      kind: "fairness",
      outcome: r.outcome,
      checklist: input.checklist as unknown as object,
      note: input.note?.trim() || null,
      reviewerId,
    },
  });
  if (r.outcome === "concerns" && q.createdById)
    await notify(
      q.createdById,
      "Fairness concerns on your question",
      input.note?.trim() || q.prompt.slice(0, 100),
    );
  await audit(reviewerId, "QUESTION_FAIRNESS_REVIEWED", "QuestionQualityReview", row.id, {
    outcome: r.outcome,
  });
  return row;
}
export const latestFairnessReview = (questionId: string) =>
  prisma.questionQualityReview.findFirst({
    where: { questionId, kind: "fairness" },
    orderBy: { createdAt: "desc" },
  });
export async function fairnessConcerns(unitId: string) {
  const rows = await prisma.questionQualityReview.findMany({
    where: { kind: "fairness", outcome: "concerns" },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const ids = new Set(
    (
      await prisma.question.findMany({
        where: { unitId, id: { in: rows.map((r) => r.questionId) } },
        select: { id: true },
      })
    ).map((q) => q.id),
  );
  return rows.filter((r) => ids.has(r.questionId));
}
