// A33 QBN027 — bulk question creation: a validated CSV becomes bank questions all-or-nothing (one transaction); exact duplicates inside the bank or file are refused with the row number; every question starts unapproved.
import { prisma } from "./prisma.js";
import { rowsFromCsv, isExactDuplicate } from "./a33-qbn-rules.js";
import { checkBankQuestion } from "./question-bank-rules.js";
import { audit, fail } from "./a33-kit.js";
import { canAuthorInUnit } from "./question-bank-access-service.js";

export async function bulkCreateQuestions(
  unitId: string,
  csv: string,
  actor: { id: string; role: string },
) {
  if (!(await canAuthorInUnit(actor, unitId)))
    fail(403, "You cannot add questions to this unit's bank.");
  const { rows, errors } = rowsFromCsv(csv);
  if (errors.length) return { created: 0, errors };
  const bank = await prisma.question.findMany({
    where: { unitId, archivedAt: null },
    select: { prompt: true },
    take: 10_000,
  });
  const problems: { line: number; message: string }[] = [];
  const data = rows.map((r) => {
    if (bank.some((b) => isExactDuplicate(b.prompt, r.prompt))) {
      problems.push({ line: r.line, message: "This question is already in the bank." });
      return null;
    }
    const c = checkBankQuestion({
      type: r.type,
      prompt: r.prompt,
      options: r.options,
      correctAnswer: r.correctAnswer,
      marks: r.marks,
      difficulty: r.difficulty,
      topic: r.topic,
      tags: r.tags,
    } as never);
    if (!c.ok) {
      problems.push({ line: r.line, message: c.message });
      return null;
    }
    return {
      unitId,
      type: c.type,
      prompt: c.prompt,
      options: c.options,
      correctAnswer: c.correctAnswer,
      marks: c.marks,
      difficulty: c.difficulty,
      topic: c.topic,
      tags: c.tags,
      explanation: r.explanation,
      createdById: actor.id,
    };
  });
  if (problems.length) return { created: 0, errors: problems };
  await prisma.question.createMany({ data: data as NonNullable<(typeof data)[number]>[] });
  await audit(actor.id, "QUESTIONS_BULK_CREATED", "Unit", unitId, { count: rows.length });
  return { created: rows.length, errors: [] };
}
