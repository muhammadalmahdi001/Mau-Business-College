// A33 QBN019 — item discrimination analysis: difficulty index (p) and discrimination index (D, upper vs lower 27%) per question, with a verdict; unit-wide ranking of weak items.
import { prisma } from "./prisma.js";
import { discrimination } from "./a33-qbn-rules.js";
import { itemData, questionOf } from "./a33-kit.js";

export async function itemAnalysis(questionId: string) {
  await questionOf(questionId);
  const rows = await itemData(questionId);
  return {
    questionId,
    ...discrimination(rows.map((r) => ({ total: r.total, correct: r.correct }))),
  };
}
export async function weakItems(unitId: string) {
  const qs = await prisma.question.findMany({
    where: { unitId, archivedAt: null, type: "mcq" },
    select: { id: true, prompt: true },
    take: 300,
  });
  const out = [];
  for (const q of qs) {
    const a = await itemAnalysis(q.id);
    if (a.flag === "negative" || a.flag === "poor")
      out.push({ ...a, prompt: q.prompt.slice(0, 120) });
  }
  return out.sort((a, b) => (a.d ?? 0) - (b.d ?? 0));
}
