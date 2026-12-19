// A34 QA007 — question-bank quality review: one dashboard per unit that combines the review results (fairness QBN021, accessibility QBN022), learner reports, pending reviewer assignments (QBN010), difficulty and discrimination (QBN019) and reuse (QBN014).
import { prisma } from "./prisma.js";
import { bankQuality, questionIssues, type QuestionHealth } from "./a34-qa-rules.js";
import { discrimination } from "./a33-qbn-rules.js";
import { teachingUnit } from "./a34-kit.js";

type Actor = { id: string; role: string };
export async function unitQualityDashboard(unitId: string, actor: Actor) {
  await teachingUnit(actor, unitId);
  const qs = await prisma.question.findMany({
    where: { unitId, archivedAt: null },
    select: { id: true, approvedById: true, prompt: true },
    take: 3000,
  });
  const ids = qs.map((q) => q.id);
  const [reviews, reports, pending, responses, uses] = await Promise.all([
    prisma.questionQualityReview.findMany({
      where: { questionId: { in: ids } },
      orderBy: { createdAt: "asc" },
      select: { questionId: true, kind: true, outcome: true },
    }),
    prisma.questionReport.groupBy({
      by: ["questionId"],
      where: { questionId: { in: ids }, status: "open" },
      _count: { _all: true },
    }),
    prisma.questionReviewAssignment.groupBy({
      by: ["questionId"],
      where: { questionId: { in: ids }, status: "pending" },
      _count: { _all: true },
    }),
    prisma.questionResponse.findMany({
      where: { questionId: { in: ids } },
      select: { questionId: true, isCorrect: true, submission: { select: { score: true } } },
      take: 100_000,
    }),
    prisma.assessmentQuestion.groupBy({
      by: ["questionId"],
      where: { questionId: { in: ids } },
      _count: { _all: true },
    }),
  ]);
  const latest = new Map<string, string>();
  for (const r of reviews) latest.set(`${r.questionId}:${r.kind}`, r.outcome);
  const rep = new Map(reports.map((r) => [r.questionId, r._count._all])),
    pen = new Map(pending.map((r) => [r.questionId, r._count._all])),
    use = new Map(uses.map((r) => [r.questionId, r._count._all]));
  const byQ = new Map<string, { total: number; correct: boolean | null }[]>();
  for (const r of responses)
    if (r.submission.score !== null)
      byQ.set(r.questionId, [
        ...(byQ.get(r.questionId) ?? []),
        { total: r.submission.score, correct: r.isCorrect },
      ]);
  const health: QuestionHealth[] = qs.map((q) => {
    const rs = byQ.get(q.id) ?? [];
    const scored = rs.filter((r) => r.correct !== null);
    const d = discrimination(rs);
    return {
      id: q.id,
      approved: !!q.approvedById,
      fairness: latest.get(`${q.id}:fairness`) ?? null,
      accessibility: latest.get(`${q.id}:accessibility`) ?? null,
      openReports: rep.get(q.id) ?? 0,
      pendingReviews: pen.get(q.id) ?? 0,
      answered: scored.length,
      pCorrect: scored.length ? scored.filter((r) => r.correct).length / scored.length : null,
      discrimination: d.d ?? null,
      uses: use.get(q.id) ?? 0,
    };
  });
  const summary = bankQuality(health);
  const prompt = new Map(qs.map((q) => [q.id, q.prompt.slice(0, 100)]));
  return {
    unitId,
    ...summary,
    worst: summary.worst.map((w) => ({ ...w, prompt: prompt.get(w.id) ?? "" })),
  };
}
export async function questionQualityCard(questionId: string, actor: Actor) {
  const q = await prisma.question.findUnique({
    where: { id: questionId },
    select: { unitId: true },
  });
  if (!q) return null;
  const d = await unitQualityDashboard(q.unitId, actor);
  const worst = d.worst.find((w) => w.id === questionId);
  return {
    questionId,
    issues: worst?.issues ?? [],
    note: worst ? undefined : "No issues found for this question.",
  };
}
export { questionIssues };
