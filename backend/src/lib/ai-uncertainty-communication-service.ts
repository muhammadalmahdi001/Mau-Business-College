// A45 AI060 — AI uncertainty communication: each answer gets a confidence score from how much of it the sources support, how many sources there were and how much the model hedged, and a plain sentence tells the learner how far to trust it; stored scores are later compared with learners' error reports to see whether the scores are honest.
import { prisma } from "./prisma.js";
import {
  confidenceScore,
  levelOf,
  wordingFor,
  hedgeCount,
  calibration,
  type UncertaintyInput,
} from "./a45-aitrust-rules.js";
import { groundingScore, type Source } from "./a45-ai-rules.js";
import { mustViewAi, bounded, type Actor } from "./a45-ai-kit.js";

export function assess(answer: string, sources: Source[], fallback = false) {
  const g = sources.length ? groundingScore(answer, sources) : null;
  const input: UncertaintyInput = {
    supportedRatio: g ? (g.total ? g.supported / g.total : 0) : 0,
    sourceCount: sources.length,
    answerChars: answer.length,
    hedgeCount: hedgeCount(answer),
    blockedOrFallback: fallback,
  };
  const score = confidenceScore(input);
  return {
    score,
    level: levelOf(score),
    wording: wordingFor(score),
    supportedRatio: Number(input.supportedRatio.toFixed(3)),
    sourceCount: sources.length,
  };
}
/** Scores an answer and stores the result against the message so reports can be compared later. */
export async function score(
  userId: string,
  i: { messageId?: string | null; answer: string; sources: Source[]; fallback?: boolean },
) {
  const a = assess(i.answer, i.sources, i.fallback);
  try {
    if (i.messageId)
      await prisma.a45AiTrustAnswerConfidence.upsert({
        where: { messageId: i.messageId },
        create: {
          messageId: i.messageId,
          userId,
          score: a.score,
          level: a.level,
          wording: a.wording,
          supportedRatio: a.supportedRatio,
          sourceCount: a.sourceCount,
        },
        update: {
          score: a.score,
          level: a.level,
          wording: a.wording,
          supportedRatio: a.supportedRatio,
          sourceCount: a.sourceCount,
        },
      });
    else
      await prisma.a45AiTrustAnswerConfidence.create({
        data: {
          userId,
          score: a.score,
          level: a.level,
          wording: a.wording,
          supportedRatio: a.supportedRatio,
          sourceCount: a.sourceCount,
        },
      });
  } catch {
    /* scoring never blocks an answer */
  }
  return a;
}
export async function forMessage(userId: string, messageId: string) {
  return prisma.a45AiTrustAnswerConfidence.findFirst({ where: { messageId, userId } });
}
/** Do low-confidence answers get reported more than high-confidence ones? */
export async function calibrationReport(actor: Actor, days = 90, now = new Date()) {
  mustViewAi(actor);
  const rows = await prisma.a45AiTrustAnswerConfidence.findMany({
    where: {
      createdAt: { gte: new Date(now.getTime() - bounded(days, 90, 1, 366) * 86_400_000) },
      messageId: { not: null },
    },
    select: { messageId: true, score: true },
    take: 50_000,
  });
  const reported = new Set(
    (
      await prisma.a45AiTrustHallucinationReport.findMany({
        where: { messageId: { in: rows.map((r) => r.messageId as string) } },
        select: { messageId: true },
      })
    ).map((r) => r.messageId),
  );
  return calibration(rows.map((r) => ({ score: r.score, reported: reported.has(r.messageId) })));
}
