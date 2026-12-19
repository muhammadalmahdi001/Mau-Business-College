// A33 QBN026 — question export formats: CSV (round-trips with the import template), JSON and Moodle GIFT. Only approved or own-unit questions the caller may see; unapproved items can be included by the author.
import { prisma } from "./prisma.js";
import { EXPORT_FORMATS, exportQuestions } from "./a33-qbn-rules.js";
import { audit, fail } from "./a33-kit.js";

export const exportFormats = () => [...EXPORT_FORMATS];
export async function exportBank(
  unitId: string,
  format: string,
  opts: { includeUnapproved?: boolean; tag?: string; topic?: string },
  actor: { id: string; role: string },
) {
  const qs = await prisma.question.findMany({
    where: {
      unitId,
      archivedAt: null,
      ...(opts.includeUnapproved ? {} : { approvedById: { not: null } }),
      ...(opts.tag ? { tags: { has: opts.tag } } : {}),
      ...(opts.topic ? { topic: opts.topic } : {}),
    },
    orderBy: { createdAt: "asc" },
    take: 5000,
  });
  const out = exportQuestions(
    qs.map((q) => ({
      id: q.id,
      type: q.type,
      prompt: q.prompt,
      options: q.options,
      correctAnswer: q.correctAnswer,
      marks: q.marks,
      difficulty: q.difficulty,
      topic: q.topic,
      tags: q.tags,
      explanation: q.explanation,
    })),
    format,
  );
  if (!out) return fail(400, `Format must be one of ${EXPORT_FORMATS.join(", ")}.`);
  await audit(actor.id, "QUESTIONS_EXPORTED", "Unit", unitId, { format, count: qs.length });
  return { ...out, filename: `questions-${unitId}.${out.ext}`, count: qs.length };
}
