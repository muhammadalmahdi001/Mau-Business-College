// A41 PORT010 — trainer feedback on portfolio items. A trainer who teaches a unit the learner is enrolled in (or a coordinator/examination officer) comments on an item with a verdict (praise, suggestion, needs work); the learner is notified and reads it on the item. Feedback is never editable after posting.
import { prisma } from "./prisma.js";
import { feedbackProblem, VERDICTS } from "./a41-port-rules.js";
import { audit, fail, notify, type Actor } from "./a41-kit.js";
import { itemOf, logAccess, mayReview } from "./portfolio-kit.js";
export const verdicts = () => VERDICTS.trainer;
export async function post(actor: Actor, itemId: string, body: string, verdict?: string) {
  const it = await itemOf(itemId);
  if (
    !["TRAINER", "PROGRAMME_COORDINATOR", "EXAMINATION_OFFICER", "SUPER_ADMIN"].includes(actor.role)
  )
    return fail(403, "Only trainers and coordinators give trainer feedback.");
  if (!(await mayReview(actor, it.studentId))) return fail(403, "You do not teach this learner.");
  if (it.reviewStatus === "draft") return fail(409, "The learner has not submitted this item yet.");
  const bad = feedbackProblem("trainer", body, verdict);
  if (bad) return fail(400, bad);
  const row = await prisma.portfolioFeedback.create({
    data: {
      itemId,
      authorUserId: actor.id,
      authorKind: "trainer",
      body: body.trim(),
      verdict: verdict ?? null,
    },
  });
  await notify(
    it.student.userId,
    "Trainer feedback on your portfolio",
    `New feedback on "${it.title}".`,
  );
  await logAccess(actor, it.studentId, itemId, "staff", "feedback");
  await audit(actor.id, "PORTFOLIO_TRAINER_FEEDBACK", "PortfolioItem", itemId, {
    verdict: verdict ?? null,
  });
  return row;
}
export async function forItem(actor: Actor, itemId: string) {
  const it = await itemOf(itemId);
  if (it.student.userId !== actor.id && !(await mayReview(actor, it.studentId)))
    return fail(403, "Not allowed.");
  return prisma.portfolioFeedback.findMany({
    where: { itemId, authorKind: "trainer" },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}
