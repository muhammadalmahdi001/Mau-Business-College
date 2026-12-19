// A33 CBA025 — independent assessment review: a reviewer who is neither the candidate, assessor nor moderator re-examines a contested decision and upholds, overturns or sends it back.
import { prisma } from "./prisma.js";
import { independentReviewProblem } from "./a33-cba-rules.js";
import { audit, evidenceOf, fail, notify } from "./a33-kit.js";

export async function recordIndependentReview(
  evidenceId: string,
  input: { outcome: string; note: string },
  actor: { id: string; role: string },
) {
  const e = await evidenceOf(evidenceId);
  const mod = await prisma.cbaModerationSample.findUnique({
    where: { evidenceId },
    select: { moderatorId: true },
  });
  const bad = independentReviewProblem({
    reviewerId: actor.id,
    assessorId: e.reviewedById,
    moderatorId: mod?.moderatorId ?? null,
    studentUserId: e.student.userId,
    outcome: input.outcome,
    note: input.note,
  });
  if (bad) fail(409, bad);
  if (e.status === "pending") fail(409, "There is no decision to review yet.");
  const row = await prisma.cbaIndependentReview.create({
    data: { evidenceId, reviewerId: actor.id, outcome: input.outcome, note: input.note.trim() },
  });
  if (input.outcome === "overturned")
    await prisma.competencyEvidence.update({
      where: { id: evidenceId },
      data: {
        status: e.status === "accepted" ? "rejected" : "accepted",
        reviewedById: actor.id,
        reviewedAt: new Date(),
        reviewNote: `Overturned on independent review: ${input.note.trim()}`.slice(0, 500),
      },
    });
  if (input.outcome === "refer_back")
    await prisma.competencyEvidence.update({
      where: { id: evidenceId },
      data: { status: "pending", reviewNote: `Referred back: ${input.note.trim()}`.slice(0, 500) },
    });
  if (e.reviewedById)
    await notify(e.reviewedById, "Independent review recorded", `Outcome: ${input.outcome}.`);
  await notify(
    e.student.userId,
    "Independent review of your evidence",
    `Outcome: ${input.outcome}.`,
  );
  await audit(actor.id, "CBA_INDEPENDENT_REVIEW", "CompetencyEvidence", evidenceId, {
    outcome: input.outcome,
  });
  return row;
}
export const reviewsFor = (evidenceId: string) =>
  prisma.cbaIndependentReview.findMany({ where: { evidenceId }, orderBy: { createdAt: "desc" } });
