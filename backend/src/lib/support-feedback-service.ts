// A37 SUP016 — support feedback across every channel (ticket, chatbot, knowledge base, appointment, troubleshooting). A learner can rate once per item; a score of 1–2 needs a reason and
// opens a follow-up task for the support desk (a notification to the team and a followUp flag), so a bad experience is answered rather than just counted. Summary shows average and low-score
// share per channel.
import { prisma } from "./prisma.js";
import { audit, fail, notify, activeUsersWithRole } from "./a35-kit.js";
import { feedbackProblem, feedbackSummary, needsFollowUp } from "./a37-sup-rules.js";
const STAFF = ["SUPER_ADMIN", "COUNSELLOR", "REGISTRAR", "QA_OFFICER", "PRINCIPAL"];
export async function submit(
  actor: { id: string; role: string },
  f: { channel: string; refId?: string; score: number; comment?: string },
) {
  const bad = feedbackProblem({ channel: f.channel, score: f.score, comment: f.comment ?? "" });
  if (bad) return fail(400, bad);
  if (
    f.refId &&
    (await prisma.supportFeedback.findFirst({
      where: { userId: actor.id, channel: f.channel, refId: f.refId },
      select: { id: true },
    }))
  )
    return fail(409, "You have already given feedback on this.");
  if (
    f.channel === "ticket" &&
    f.refId &&
    !(await prisma.helpdeskTicket.findFirst({
      where: { id: f.refId, raisedById: actor.id },
      select: { id: true },
    }))
  )
    return fail(404, "That is not one of your tickets.");
  const row = await prisma.supportFeedback.create({
    data: {
      userId: actor.id,
      channel: f.channel,
      refId: f.refId ?? null,
      score: f.score,
      comment: f.comment?.trim() || null,
    },
  });
  if (needsFollowUp(f.score))
    for (const u of await activeUsersWithRole("COUNSELLOR", 3))
      await notify(
        u,
        "Low support rating needs follow-up",
        `A learner rated ${f.channel} support ${f.score}/5: ${(f.comment ?? "").slice(0, 120)}`,
      );
  return { id: row.id, followUp: needsFollowUp(f.score) };
}
export async function followUps(actor: { role: string }) {
  if (!STAFF.includes(actor.role)) return fail(403, "Not allowed.");
  return prisma.supportFeedback.findMany({
    where: { score: { lte: 2 }, followUpAt: null },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
}
export async function markFollowedUp(
  actor: { id: string; role: string },
  id: string,
  now = new Date(),
) {
  if (!STAFF.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.supportFeedback.updateMany({
    where: { id, followUpAt: null },
    data: { followUpAt: now, followUpById: actor.id },
  });
  if (!r.count) return fail(404, "Nothing to follow up.");
  await audit(actor.id, "SUPPORT_FEEDBACK_FOLLOWED_UP", "SupportFeedback", id);
  return { done: true };
}
export async function summary(actor: { role: string }, days = 90) {
  if (!STAFF.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.supportFeedback.findMany({
    where: { createdAt: { gt: new Date(Date.now() - days * 86_400_000) } },
    select: { channel: true, score: true },
    take: 20_000,
  });
  return {
    days,
    responses: rows.length,
    byChannel: feedbackSummary(rows),
    awaitingFollowUp: await prisma.supportFeedback.count({
      where: { score: { lte: 2 }, followUpAt: null },
    }),
  };
}
export const mine = (actor: { id: string }) =>
  prisma.supportFeedback.findMany({
    where: { userId: actor.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { id: true, channel: true, score: true, createdAt: true },
  });
