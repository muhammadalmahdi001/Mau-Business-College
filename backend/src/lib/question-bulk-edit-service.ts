// A33 QBN028 — bulk question editing: change difficulty, topic, marks or tags on a selection of up to 200 questions in one transaction; question wording is never touched, and approved questions keep their approval.
import { prisma } from "./prisma.js";
import { applyBulkTags, bulkChangeProblem, type BulkChange } from "./a33-qbn-rules.js";
import { audit, fail } from "./a33-kit.js";
import { canAuthorInUnit } from "./question-bank-access-service.js";

export async function bulkEditQuestions(
  unitId: string,
  ids: string[],
  change: BulkChange,
  actor: { id: string; role: string },
) {
  if (!(await canAuthorInUnit(actor, unitId))) fail(403, "You cannot edit this unit's bank.");
  const bad = bulkChangeProblem(change, ids.length);
  if (bad) fail(400, bad);
  const qs = await prisma.question.findMany({
    where: { id: { in: ids }, unitId, archivedAt: null },
    select: { id: true, tags: true },
  });
  if (qs.length !== new Set(ids).size)
    fail(
      404,
      `${new Set(ids).size - qs.length} selected question(s) are not in this unit or are archived.`,
    );
  await prisma.$transaction(
    qs.map((q) =>
      prisma.question.update({
        where: { id: q.id },
        data: {
          ...(change.difficulty ? { difficulty: change.difficulty } : {}),
          ...(change.topic !== undefined ? { topic: change.topic?.trim() || null } : {}),
          ...(change.marks !== undefined ? { marks: change.marks } : {}),
          ...(change.addTags || change.removeTags ? { tags: applyBulkTags(q.tags, change) } : {}),
          updatedAt: new Date(),
        },
      }),
    ),
  );
  await audit(actor.id, "QUESTIONS_BULK_EDITED", "Unit", unitId, { count: qs.length, change });
  return { updated: qs.length };
}
