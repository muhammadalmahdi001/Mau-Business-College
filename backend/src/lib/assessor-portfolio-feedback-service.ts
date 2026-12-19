// A41 PORT011 — assessor feedback on portfolio items. Only an assessor appointed for the item's competency (or the examination officer) can give it, with a competence verdict (competent, not yet competent, more evidence needed). A "more evidence needed" verdict moves a submitted item back to "changes requested" so the learner can add to it.
import { prisma } from "./prisma.js";
import { feedbackProblem, VERDICTS } from "./a41-port-rules.js";
import { audit, fail, notify, type Actor } from "./a41-kit.js";
import { isAssessorFor, itemOf, logAccess } from "./portfolio-kit.js";
export const verdicts = () => VERDICTS.assessor;
export async function post(actor: Actor, itemId: string, body: string, verdict?: string) {
  const it = await itemOf(itemId);
  const ok =
    actor.role === "EXAMINATION_OFFICER" || (await isAssessorFor(actor.id, it.competencyId));
  if (!ok) return fail(403, "You are not an assessor for this item's competency.");
  if (it.reviewStatus === "draft") return fail(409, "The learner has not submitted this item yet.");
  const bad = feedbackProblem("assessor", body, verdict);
  if (bad) return fail(400, bad);
  const row = await prisma.portfolioFeedback.create({
    data: {
      itemId,
      authorUserId: actor.id,
      authorKind: "assessor",
      body: body.trim(),
      verdict: verdict ?? null,
    },
  });
  if (verdict === "more_evidence_needed" && it.reviewStatus === "submitted")
    await prisma.portfolioItem.update({
      where: { id: itemId },
      data: {
        reviewStatus: "changes_requested",
        reviewedById: actor.id,
        reviewedAt: new Date(),
        reviewNote: "Assessor asked for more evidence.",
      },
    });
  await notify(
    it.student.userId,
    "Assessor feedback on your portfolio",
    `New assessor feedback on "${it.title}": ${verdict ? verdict.replace(/_/g, " ") : "comment"}.`,
  );
  await logAccess(actor, it.studentId, itemId, "staff", "feedback");
  await audit(actor.id, "PORTFOLIO_ASSESSOR_FEEDBACK", "PortfolioItem", itemId, {
    verdict: verdict ?? null,
  });
  return row;
}
export async function forItem(actor: Actor, itemId: string) {
  const it = await itemOf(itemId);
  if (
    it.student.userId !== actor.id &&
    actor.role !== "EXAMINATION_OFFICER" &&
    !(await isAssessorFor(actor.id, it.competencyId))
  )
    return fail(403, "Not allowed.");
  return prisma.portfolioFeedback.findMany({
    where: { itemId, authorKind: "assessor" },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}
