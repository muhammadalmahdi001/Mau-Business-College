// A33 QBN016 — question exposure tracking: the share of the cohort that has seen a question; over-exposed questions (>60% of at least 20 candidates) are flagged for rotation.
import { prisma } from "./prisma.js";
import { exposureFlag, exposureRate } from "./a33-qbn-rules.js";
import { questionOf } from "./a33-kit.js";

export async function exposureFor(questionId: string) {
  const q = await questionOf(questionId);
  const cohort = await prisma.enrollment.count({
    where: { unitId: q.unitId, status: { not: "withdrawn" } },
  });
  const seen = (
    await prisma.questionResponse.findMany({
      where: { questionId },
      select: { submission: { select: { studentUserId: true } } },
      take: 50_000,
    })
  ).map((r) => r.submission.studentUserId);
  const distinct = new Set(seen).size,
    rate = exposureRate(distinct, cohort);
  return {
    questionId,
    cohort,
    seenBy: distinct,
    ratePercent: rate,
    flag: exposureFlag(rate, cohort),
  };
}
export async function overexposed(unitId: string) {
  const qs = await prisma.question.findMany({
    where: { unitId, archivedAt: null, approvedById: { not: null } },
    select: { id: true },
    take: 300,
  });
  const out = [];
  for (const q of qs) {
    const e = await exposureFor(q.id);
    if (e.flag === "overexposed") out.push(e);
  }
  return out.sort((a, b) => b.ratePercent - a.ratePercent);
}
