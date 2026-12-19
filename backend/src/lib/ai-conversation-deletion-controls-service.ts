// A45 AI063 — AI conversation deletion controls: a learner deletes one conversation, everything older than N days, or their whole history (typing DELETE ALL); conversations under an unresolved hallucination report are kept for the reviewer and the learner is told which; each deletion is logged by count, never by content.
import { prisma } from "./prisma.js";
import { deletionProblem, splitHeld, cutoff } from "./a45-aitrust-rules.js";
import { heldConversationIds } from "./ai-hallucination-reporting-service.js";
import { fail, audit, mustViewAi, bounded, type Actor } from "./a45-ai-kit.js";

export type DeleteInput = {
  scope: string;
  conversationId?: string;
  olderThanDays?: number;
  confirm?: string;
};
export async function deleteMine(actor: Actor, i: DeleteInput, now = new Date()) {
  const bad = deletionProblem(i);
  if (bad) fail(400, bad);
  const where =
    i.scope === "one"
      ? { userId: actor.id, id: i.conversationId }
      : i.scope === "older_than"
        ? { userId: actor.id, startedAt: { lt: cutoff(now, i.olderThanDays as number) } }
        : { userId: actor.id };
  const rows = await prisma.aiConversation.findMany({ where, select: { id: true }, take: 5000 });
  if (i.scope === "one" && !rows.length) return fail(404, "Conversation not found.");
  const { deletable, held } = splitHeld(
    rows.map((r) => r.id),
    await heldConversationIds(actor.id),
  );
  const messages = deletable.length
    ? (await prisma.aiMessage.deleteMany({ where: { conversationId: { in: deletable } } })).count
    : 0;
  const conversations = deletable.length
    ? (await prisma.aiConversation.deleteMany({ where: { id: { in: deletable } } })).count
    : 0;
  await prisma.a45AiTrustDeletionLog.create({
    data: {
      userId: actor.id,
      actorId: actor.id,
      scope: i.scope,
      conversations,
      messages,
      held: held.length,
    },
  });
  await audit(actor.id, "ai.history.delete", "AiConversation", actor.id, {
    scope: i.scope,
    conversations,
    messages,
    held: held.length,
  });
  return {
    deletedConversations: conversations,
    deletedMessages: messages,
    keptForReview: held.length,
    note: held.length
      ? "Some conversations were kept because an answer in them is under review. They will be deletable once the review ends."
      : null,
  };
}
export async function myLog(actor: Actor) {
  return prisma.a45AiTrustDeletionLog.findMany({
    where: { userId: actor.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}
export async function report(actor: Actor, days = 90, now = new Date()) {
  mustViewAi(actor);
  const rows = await prisma.a45AiTrustDeletionLog.groupBy({
    by: ["scope"],
    where: { createdAt: { gte: new Date(now.getTime() - bounded(days, 90, 1, 366) * 86_400_000) } },
    _count: { _all: true },
    _sum: { conversations: true, messages: true, held: true },
  });
  return rows.map((r) => ({
    scope: r.scope,
    requests: r._count._all,
    conversations: r._sum.conversations ?? 0,
    messages: r._sum.messages ?? 0,
    held: r._sum.held ?? 0,
  }));
}
