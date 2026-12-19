// A45 AI062 — AI conversation history controls: a learner chooses whether their AI conversations are kept at all and for how long (never longer than the institution's retention), and the list they see respects that choice.
import { prisma } from "./prisma.js";
import {
  retainProblem,
  shouldStoreHistory,
  visibleConversations,
  effectiveDays,
  defaultHistory,
  type HistorySetting,
} from "./a45-aitrust-rules.js";
import { policyDays } from "./ai-data-retention-policies-service.js";
import { fail, audit, bounded, type Actor } from "./a45-ai-kit.js";

export async function get(userId: string): Promise<HistorySetting> {
  const s = await prisma.a45AiTrustHistorySetting
    .findUnique({ where: { userId } })
    .catch(() => null);
  return s ? { historyEnabled: s.historyEnabled, retainDays: s.retainDays } : defaultHistory;
}
export async function set(
  actor: Actor,
  i: { historyEnabled: boolean; retainDays?: number | null },
) {
  const bad = retainProblem(i.retainDays ?? null);
  if (bad) fail(400, bad);
  const org = await policyDays(actor.role);
  if (i.retainDays != null && i.retainDays > org)
    fail(400, `The institution keeps AI history for at most ${org} days; choose ${org} or fewer.`);
  const row = await prisma.a45AiTrustHistorySetting.upsert({
    where: { userId: actor.id },
    create: {
      userId: actor.id,
      historyEnabled: i.historyEnabled,
      retainDays: i.retainDays ?? null,
    },
    update: {
      historyEnabled: i.historyEnabled,
      retainDays: i.retainDays ?? null,
      updatedAt: new Date(),
    },
  });
  await audit(actor.id, "ai.history.settings", "A45AiTrustHistorySetting", row.id, {
    historyEnabled: i.historyEnabled,
    retainDays: i.retainDays ?? null,
  });
  return { ...row, effectiveDays: effectiveDays(org, row.retainDays), institutionDays: org };
}
/** Asked before an AI message is saved. When history is off nothing is stored. */
export async function mayStore(userId: string) {
  return shouldStoreHistory(await get(userId));
}
export async function list(actor: Actor, limit = 50, now = new Date()) {
  const s = await get(actor.id);
  const org = await policyDays(actor.role);
  const rows = await prisma.aiConversation.findMany({
    where: { userId: actor.id },
    orderBy: { startedAt: "desc" },
    take: 500,
    select: { id: true, context: true, startedAt: true, _count: { select: { messages: true } } },
  });
  return {
    setting: s,
    institutionDays: org,
    conversations: visibleConversations(rows, s, now, org).slice(0, bounded(limit, 50, 1, 200)),
  };
}
export async function read(actor: Actor, conversationId: string) {
  const c = await prisma.aiConversation.findUnique({
    where: { id: conversationId },
    include: { messages: { orderBy: { createdAt: "asc" }, take: 500 } },
  });
  if (!c || c.userId !== actor.id) return fail(404, "Conversation not found.");
  const s = await get(actor.id);
  if (!visibleConversations([c], s, new Date(), await policyDays(actor.role)).length)
    return fail(404, "That conversation is older than your history setting.");
  return c;
}
