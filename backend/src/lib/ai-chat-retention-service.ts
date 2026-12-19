// A38 PRV023 — AI conversation retention controls. Support-assistant messages (SupportChatMessage) are kept for a configurable number of days (setting prv.chat.retainDays, default 180) and then
// removed; chats handed to a ticket keep their transcript on the ticket. Learners can delete their own chat history at any time. A nightly sweep (and a dry run) enforces the period.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { chatCutoff, chatRetentionProblem } from "./a38-prv-rules.js";
import { record } from "./setting-change-service.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL"],
  KEY = "prv.chat.retainDays";
export async function days() {
  const r = await prisma.systemSetting.findUnique({ where: { key: KEY } }).catch(() => null);
  return typeof r?.value === "number" ? r.value : 180;
}
export async function setDays(actor: { id: string; role: string }, d: number) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = chatRetentionProblem(d);
  if (bad) return fail(400, bad);
  await record(actor.id, KEY, d, "AI chat retention");
  await audit(actor.id, "PRIVACY_CHAT_RETENTION_SET", "SystemSetting", KEY, { days: d });
  return { retainDays: d };
}
export async function status(actor: { role: string }, now = new Date()) {
  if (![...ADMINS, "AUDITOR", "QA_OFFICER"].includes(actor.role)) return fail(403, "Not allowed.");
  const d = await days(),
    cutoff = chatCutoff(now, d);
  const [total, due, oldest] = await Promise.all([
    prisma.supportChatMessage.count(),
    prisma.supportChatMessage.count({ where: { createdAt: { lt: cutoff } } }),
    prisma.supportChatMessage.findFirst({
      orderBy: { createdAt: "asc" },
      select: { createdAt: true },
    }),
  ]);
  return {
    retainDays: d,
    messages: total,
    dueForRemoval: due,
    oldestMessage: oldest?.createdAt ?? null,
  };
}
export async function sweep(
  actor: { id: string; role: string } | null,
  dryRun: boolean,
  now = new Date(),
) {
  if (actor && !ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const cutoff = chatCutoff(now, await days());
  const held = await prisma.legalHold.count({
    where: { recordClass: "chat_messages", releasedAt: null },
  });
  if (held) return { dryRun, held: true, deleted: 0 };
  const n = dryRun
    ? await prisma.supportChatMessage.count({ where: { createdAt: { lt: cutoff } } })
    : (await prisma.supportChatMessage.deleteMany({ where: { createdAt: { lt: cutoff } } })).count;
  if (!dryRun) {
    await prisma.supportChatSession.deleteMany({
      where: { createdAt: { lt: cutoff }, ticketId: null, status: { not: "open" } },
    });
    await audit(actor?.id ?? null, "PRIVACY_CHAT_SWEEP", "SupportChatMessage", "sweep", {
      deleted: n,
    });
  }
  return { dryRun, held: false, deleted: n };
}
export async function deleteMine(userId: string) {
  const ss = await prisma.supportChatSession.findMany({
      where: { userId },
      select: { id: true, ticketId: true },
      take: 2000,
    }),
    ids = ss.map((s) => s.id);
  const n = (await prisma.supportChatMessage.deleteMany({ where: { sessionId: { in: ids } } }))
    .count;
  await prisma.supportChatSession.deleteMany({
    where: { id: { in: ss.filter((s) => !s.ticketId).map((s) => s.id) } },
  });
  await audit(userId, "PRIVACY_CHAT_DELETED_BY_USER", "SupportChatSession", userId, {
    messages: n,
  });
  return {
    deletedMessages: n,
    note: "Chats that became support tickets keep their ticket record.",
  };
}
let timer: NodeJS.Timeout | null = null;
export const startChatRetentionSweep = () => {
  if (timer) return;
  timer = setInterval(() => {
    if (new Date().getUTCHours() === 2) void sweep(null, false).catch(() => undefined);
  }, 3_600_000);
  timer.unref();
};
