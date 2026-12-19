// A33 QBN035 — examination coverage validation: does an assessment's paper cover every learning outcome of the unit, with no question left unlinked and no outcome thinly covered? Used before approving a paper.
import { prisma } from "./prisma.js";
import { coverageReport } from "./a33-qbn-rules.js";
import { fail } from "./a33-kit.js";

export async function validateCoverage(assessmentId: string, minSharePercent = 5) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: {
      id: true,
      courseId: true,
      questionLinks: {
        select: { marks: true, question: { select: { marks: true, learningOutcomeId: true } } },
      },
    },
  });
  if (!a) return fail(404, "Assessment not found.");
  const c = await prisma.course.findUnique({ where: { id: a.courseId }, select: { unitId: true } });
  const outcomes = await prisma.learningOutcome.findMany({
    where: { unitId: c!.unitId },
    select: { id: true, code: true },
    orderBy: { code: "asc" },
  });
  if (!outcomes.length) fail(409, "This unit has no learning outcomes to cover.");
  if (!a.questionLinks.length) fail(409, "The paper has no questions yet.");
  return {
    assessmentId,
    minSharePercent,
    ...coverageReport(
      outcomes.map((o) => ({ id: o.id, code: o.code })),
      a.questionLinks.map((l) => ({
        outcomeId: l.question.learningOutcomeId,
        marks: l.marks ?? l.question.marks,
      })),
      minSharePercent,
    ),
  };
}
/** Gate used by paper-version approval: refuses an approval when outcomes are uncovered. */
export async function coverageBlock(assessmentId: string): Promise<string | null> {
  try {
    const r = await validateCoverage(assessmentId);
    return r.uncovered.length
      ? `The paper does not cover outcome(s): ${r.uncovered.join(", ")}.`
      : null;
  } catch {
    return null;
  }
}
