// A33 QBN015 — duplicate detection: word-overlap similarity against the unit's bank; exact (after normalising) duplicates are refused when a question is created.
import { prisma } from "./prisma.js";
import { findDuplicates, isExactDuplicate } from "./a33-qbn-rules.js";
import { fail } from "./a33-kit.js";

export async function similarQuestions(
  unitId: string,
  prompt: string,
  threshold = 0.8,
  excludeId?: string,
) {
  const bank = await prisma.question.findMany({
    where: { unitId, archivedAt: null, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { id: true, prompt: true },
    take: 5000,
  });
  return findDuplicates(prompt, bank, threshold);
}
/** Called by createBankQuestion: refuse a prompt that is the same question again. */
export async function assertNotExactDuplicate(unitId: string, prompt: string) {
  const near = await similarQuestions(unitId, prompt, 0.95);
  const exact = near.find((n) => isExactDuplicate(n.prompt, prompt));
  if (exact)
    fail(409, `This question already exists in the bank (id ${exact.id}). Edit or reuse that one.`);
}
export async function duplicateClusters(unitId: string, threshold = 0.85) {
  const bank = await prisma.question.findMany({
    where: { unitId, archivedAt: null },
    select: { id: true, prompt: true },
    take: 1500,
  });
  const out: { a: string; b: string; score: number }[] = [];
  for (let i = 0; i < bank.length; i++)
    for (const d of findDuplicates(bank[i].prompt, bank.slice(i + 1), threshold))
      out.push({ a: bank[i].id, b: d.id, score: d.score });
  return out.sort((x, y) => y.score - x.score).slice(0, 100);
}
