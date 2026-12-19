// A45 AI084 — AI grounding-quality evaluation: an answer is compared sentence by sentence with the sources it was given; the share of sentences the sources support, and any citation to a source that was never supplied, give a grounded / partly grounded / ungrounded verdict.
import { prisma } from "./prisma.js";
import { groundingScore, type Source } from "./a45-ai-rules.js";
import { fail, mustViewAi, mustAdminAi, j, bounded, type Actor } from "./a45-ai-kit.js";

export async function evaluate(
  userId: string | null,
  i: {
    feature: string;
    question?: string | null;
    answer: string;
    sources: Source[];
    callLogId?: string | null;
  },
  persist = true,
) {
  if (!i.answer.trim()) fail(400, "There is no answer to evaluate.");
  if (i.answer.length > 40_000) fail(400, "Answers over 40,000 characters are not evaluated.");
  if (i.sources.length > 50) fail(400, "At most 50 sources.");
  const g = groundingScore(i.answer, i.sources);
  if (!persist) return { ...g, id: null as string | null };
  const row = await prisma.a45AiGroundingEval.create({
    data: {
      userId,
      feature: i.feature,
      callLogId: i.callLogId ?? null,
      question: i.question?.slice(0, 500) ?? null,
      answer: i.answer.slice(0, 8000),
      score: g.score,
      supportedSentences: g.supported,
      totalSentences: g.total,
      citations: j({ cited: g.citedIds, unknown: g.unknownCitations }),
      verdict: g.verdict,
    },
  });
  return { ...g, id: row.id };
}
/** Staff can test an answer against sources without saving it. */
export async function check(actor: Actor, i: { answer: string; sources: Source[] }) {
  mustViewAi(actor);
  return evaluate(null, { feature: "manual-check", answer: i.answer, sources: i.sources }, false);
}
export async function record(
  actor: Actor,
  i: { feature: string; question?: string; answer: string; sources: Source[] },
) {
  return evaluate(actor.id, i, true);
}
export async function summary(actor: Actor, days = 30, now = new Date()) {
  mustViewAi(actor);
  const rows = await prisma.a45AiGroundingEval.findMany({
    where: { createdAt: { gte: new Date(now.getTime() - bounded(days, 30, 1, 366) * 86_400_000) } },
    select: { feature: true, score: true, verdict: true },
    take: 20_000,
  });
  const by = new Map<string, number[]>();
  for (const r of rows) by.set(r.feature, [...(by.get(r.feature) ?? []), r.score]);
  return {
    evaluated: rows.length,
    avgScore: rows.length
      ? Number((rows.reduce((s, r) => s + r.score, 0) / rows.length).toFixed(3))
      : null,
    ungrounded: rows.filter((r) => r.verdict === "ungrounded").length,
    byFeature: [...by.entries()].map(([feature, v]) => ({
      feature,
      n: v.length,
      avg: Number((v.reduce((a, b) => a + b, 0) / v.length).toFixed(3)),
    })),
  };
}
export async function worst(actor: Actor, limit = 20) {
  mustViewAi(actor);
  return prisma.a45AiGroundingEval.findMany({
    where: { verdict: { in: ["ungrounded", "partly_grounded"] } },
    orderBy: { score: "asc" },
    take: bounded(limit, 20, 1, 100),
    select: {
      id: true,
      feature: true,
      score: true,
      verdict: true,
      question: true,
      createdAt: true,
    },
  });
}
export async function remove(actor: Actor, id: string) {
  mustAdminAi(actor);
  const r = await prisma.a45AiGroundingEval.deleteMany({ where: { id } });
  return r.count ? { removed: true } : fail(404, "Evaluation not found.");
}
