// A33 CBA022 — evidence authenticity review: the assessor records how authenticity was checked (interview, work sample, third party…) and the outcome; a "not_authentic" finding is flagged to the registrar.
import { prisma } from "./prisma.js";
import { authenticityReviewProblem } from "./a33-cba-rules.js";
import { audit, evidenceOf, fail, notify } from "./a33-kit.js";

export async function reviewAuthenticity(
  evidenceId: string,
  input: { method: string; outcome: string; note?: string | null },
  actor: { id: string; role: string },
) {
  const e = await evidenceOf(evidenceId);
  const declared = !!(await prisma.evidenceAuthenticityDeclaration.findUnique({
    where: { evidenceId },
    select: { id: true },
  }));
  const bad = authenticityReviewProblem({
    ...input,
    note: input.note ?? null,
    hasDeclaration: declared,
  });
  if (bad) fail(409, bad);
  const row = await prisma.evidenceAuthenticityReview.create({
    data: {
      evidenceId,
      method: input.method,
      outcome: input.outcome,
      note: input.note?.trim() || null,
      reviewerId: actor.id,
    },
  });
  if (input.outcome === "not_authentic") {
    for (const u of await prisma.user.findMany({
      where: { role: { in: ["REGISTRAR", "QA_OFFICER"] } },
      select: { id: true },
      take: 10,
    }))
      await notify(
        u.id,
        "Evidence found not authentic",
        `An assessor reported evidence ${evidenceId.slice(-6)} as not authentic. Review under the academic integrity procedure.`,
      );
    await prisma.competencyEvidence.update({
      where: { id: evidenceId },
      data: {
        status: "rejected",
        reviewedById: actor.id,
        reviewedAt: new Date(),
        reviewNote: "Authenticity could not be confirmed.",
      },
    });
  }
  await audit(actor.id, "EVIDENCE_AUTHENTICITY_REVIEWED", "CompetencyEvidence", evidenceId, {
    outcome: input.outcome,
    student: e.studentId,
  });
  return row;
}
export const latestAuthenticity = (evidenceId: string) =>
  prisma.evidenceAuthenticityReview.findFirst({
    where: { evidenceId },
    orderBy: { createdAt: "desc" },
  });
export const authenticityHistory = (evidenceId: string) =>
  prisma.evidenceAuthenticityReview.findMany({
    where: { evidenceId },
    orderBy: { createdAt: "desc" },
  });
