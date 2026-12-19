// A43 LIVE010 — chat integration: in-class chat with slow mode, length and link limits, blocked words (masked and flagged), host mute and hide, and a read-after-id poll for clients.
import { prisma } from "./prisma.js";
import { moderateChat, type ChatPolicy } from "./a43-live-rules.js";
import { mustJoin, mustHost, isHostLike, logEvent, displayNameOf } from "./a43-live-support.js";
import { fail, type Actor } from "./a43-kit.js";
const DEFAULT: ChatPolicy = {
  slowModeMs: 3000,
  maxLength: 500,
  blocked: ["idiot", "stupid", "shut up"],
  mutedUserIds: [],
  maxLinksPerMessage: 1,
};
async function policyOf(sessionId: string): Promise<ChatPolicy> {
  const muted = await prisma.a43LiveEvent.findMany({
    where: { sessionId, kind: { in: ["chat_mute", "chat_unmute"] } },
    orderBy: { at: "asc" },
    take: 2000,
  });
  const m = new Set<string>();
  for (const e of muted) {
    if (e.kind === "chat_mute") m.add(e.userId);
    else m.delete(e.userId);
  }
  return { ...DEFAULT, mutedUserIds: [...m] };
}
export async function post(
  actor: Actor,
  sessionId: string,
  input: { body: string; replyToId?: string },
  now = new Date(),
) {
  const s = await mustJoin(actor, sessionId);
  if (s.status === "ENDED" || s.status === "CANCELLED")
    fail(409, "Chat is closed because the class is over.");
  const last = await prisma.a43LiveChat.findFirst({
    where: { sessionId, userId: actor.id },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  const m = moderateChat(
    input.body,
    actor.id,
    last?.createdAt ?? null,
    isHostLike(actor, s) ? "TRAINER" : "STUDENT",
    await policyOf(sessionId),
    now,
  );
  if (!m.ok) return fail(429, m.reason ?? "Message not sent.");
  const row = await prisma.a43LiveChat.create({
    data: {
      sessionId,
      userId: actor.id,
      body: m.text,
      flagged: m.flagged,
      replyToId: input.replyToId ?? null,
      createdAt: now,
    },
  });
  await logEvent(sessionId, actor.id, "chat", {}, now);
  return { id: row.id, body: row.body, flagged: row.flagged };
}
export async function since(actor: Actor, sessionId: string, afterId?: string, limit = 100) {
  const s = await mustJoin(actor, sessionId);
  const after = afterId
    ? await prisma.a43LiveChat.findUnique({ where: { id: afterId }, select: { createdAt: true } })
    : null;
  const host = isHostLike(actor, s);
  const rows = await prisma.a43LiveChat.findMany({
    where: {
      sessionId,
      ...(after ? { createdAt: { gt: after.createdAt } } : {}),
      ...(host ? {} : { hidden: false }),
    },
    orderBy: { createdAt: "asc" },
    take: Math.min(limit, 200),
  });
  const names = new Map<string, string>();
  for (const u of new Set(rows.map((r) => r.userId))) names.set(u, await displayNameOf(u));
  return rows.map((r) => ({
    id: r.id,
    who: names.get(r.userId),
    userId: r.userId,
    body: r.body,
    at: r.createdAt,
    flagged: host ? r.flagged : undefined,
    hidden: host ? r.hidden : undefined,
  }));
}
export async function hide(actor: Actor, messageId: string, hidden = true) {
  const m = await prisma.a43LiveChat.findUnique({ where: { id: messageId } });
  if (!m) return fail(404, "Message not found.");
  await mustHost(actor, m.sessionId);
  await prisma.a43LiveChat.update({ where: { id: messageId }, data: { hidden } });
  return { id: messageId, hidden };
}
export async function mute(actor: Actor, sessionId: string, userId: string, on: boolean) {
  await mustHost(actor, sessionId);
  await logEvent(sessionId, userId, on ? "chat_mute" : "chat_unmute", { by: actor.id });
  return { userId, muted: on };
}
export async function transcript(actor: Actor, sessionId: string) {
  await mustHost(actor, sessionId);
  const rows = await prisma.a43LiveChat.findMany({
    where: { sessionId },
    orderBy: { createdAt: "asc" },
    take: 5000,
  });
  const names = new Map<string, string>();
  for (const u of new Set(rows.map((r) => r.userId))) names.set(u, await displayNameOf(u));
  return rows.map((r) => ({
    at: r.createdAt,
    who: names.get(r.userId),
    message: r.body,
    hidden: r.hidden,
  }));
}
