// A45 AI061 — AI hallucination reporting: a learner or staff member reports the part of an answer that was wrong; the report is prioritised by category and the answer's confidence, enters a review queue, and moves open > confirmed or not-an-error > fixed with the reviewer's note; the reporter is told the outcome.
import { prisma } from "./prisma.js";
import {
  reportProblem,
  reportPriority,
  reportTransition,
  REPORT_STATUSES,
  REPORT_CATEGORIES,
} from "./a45-aitrust-rules.js";
import { fail, audit, notify, mustViewAi, bounded, type Actor } from "./a45-ai-kit.js";

const REVIEWERS = ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "TRAINER", "EXAMINATION_OFFICER"];
export async function report(
  actor: Actor,
  i: {
    messageId?: string | null;
    conversationId?: string | null;
    category: string;
    claim: string;
    detail?: string | null;
  },
) {
  const bad = reportProblem(i);
  if (bad) fail(400, bad);
  if (i.messageId) {
    const m = await prisma.aiMessage.findUnique({
      where: { id: i.messageId },
      select: { conversation: { select: { userId: true } } },
    });
    if (!m) return fail(404, "That message was not found.");
    if (m.conversation.userId !== actor.id && !REVIEWERS.includes(actor.role))
      return fail(403, "You can only report your own AI conversations.");
  }
  const dup = i.messageId
    ? await prisma.a45AiTrustHallucinationReport.findFirst({
        where: { reporterId: actor.id, messageId: i.messageId, status: "open" },
      })
    : null;
  if (dup) return fail(409, "You already reported this answer; a reviewer will look at it.");
  const conf = i.messageId
    ? await prisma.a45AiTrustAnswerConfidence.findUnique({ where: { messageId: i.messageId } })
    : null;
  const row = await prisma.a45AiTrustHallucinationReport.create({
    data: {
      reporterId: actor.id,
      messageId: i.messageId ?? null,
      conversationId: i.conversationId ?? null,
      category: i.category,
      claim: i.claim.trim(),
      detail: i.detail ?? null,
      priority: reportPriority(i.category, conf?.score),
      status: "open",
    },
  });
  await audit(actor.id, "ai.hallucination.report", "A45AiTrustHallucinationReport", row.id, {
    category: i.category,
    priority: row.priority,
  });
  return row;
}
export async function queue(actor: Actor, status = "open", limit = 100) {
  mustViewAi(actor);
  if (!(REPORT_STATUSES as readonly string[]).includes(status))
    fail(400, `Status must be one of ${REPORT_STATUSES.join(", ")}.`);
  const rows = await prisma.a45AiTrustHallucinationReport.findMany({
    where: { status },
    take: bounded(limit, 100, 1, 500),
  });
  const rank = { high: 0, normal: 1, low: 2 } as Record<string, number>;
  return rows.sort(
    (a, b) =>
      (rank[a.priority] ?? 1) - (rank[b.priority] ?? 1) ||
      a.createdAt.getTime() - b.createdAt.getTime(),
  );
}
export async function resolve(actor: Actor, id: string, to: string, resolution: string) {
  mustViewAi(actor);
  if (!(REPORT_STATUSES as readonly string[]).includes(to)) fail(400, "Unknown status.");
  const r = await prisma.a45AiTrustHallucinationReport.findUnique({ where: { id } });
  if (!r) return fail(404, "Report not found.");
  const bad = reportTransition(r.status, to);
  if (bad) fail(409, bad);
  if (resolution.trim().length < 5) fail(400, "Write a short note for the person who reported it.");
  if (r.reporterId === actor.id) fail(403, "You cannot review your own report.");
  const u = await prisma.a45AiTrustHallucinationReport.update({
    where: { id },
    data: {
      status: to,
      reviewerId: actor.id,
      resolution: resolution.trim(),
      resolvedAt: to === "open" ? null : new Date(),
    },
  });
  await audit(actor.id, "ai.hallucination.review", "A45AiTrustHallucinationReport", id, { to });
  await notify(
    r.reporterId,
    "Your AI answer report",
    `A reviewer marked your report "${to.replace(/_/g, " ")}": ${resolution.trim()}`,
  ).catch(() => undefined);
  return u;
}
export async function mine(actor: Actor) {
  return prisma.a45AiTrustHallucinationReport.findMany({
    where: { reporterId: actor.id },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}
export async function stats(actor: Actor, days = 90, now = new Date()) {
  mustViewAi(actor);
  const rows = await prisma.a45AiTrustHallucinationReport.groupBy({
    by: ["category", "status"],
    where: { createdAt: { gte: new Date(now.getTime() - bounded(days, 90, 1, 366) * 86_400_000) } },
    _count: { _all: true },
  });
  return {
    categories: REPORT_CATEGORIES,
    rows: rows.map((r) => ({ category: r.category, status: r.status, count: r._count._all })),
  };
}
/** Conversation ids that must be kept while a report on them is unresolved (used by deletion). */
export async function heldConversationIds(userId: string): Promise<Set<string>> {
  const rs = await prisma.a45AiTrustHallucinationReport.findMany({
    where: {
      status: { in: ["open", "confirmed"] },
      OR: [{ reporterId: userId }, { conversationId: { not: null } }],
    },
    select: { conversationId: true, messageId: true },
    take: 2000,
  });
  const msgIds = rs.map((r) => r.messageId).filter(Boolean) as string[];
  const msgs = msgIds.length
    ? await prisma.aiMessage.findMany({
        where: { id: { in: msgIds } },
        select: { conversationId: true },
      })
    : [];
  return new Set([
    ...(rs.map((r) => r.conversationId).filter(Boolean) as string[]),
    ...msgs.map((m) => m.conversationId),
  ]);
}
