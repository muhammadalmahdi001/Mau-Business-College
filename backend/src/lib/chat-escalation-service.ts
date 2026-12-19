// A37 SUP026 — chatbot-to-human escalation. When the assistant cannot help (two misses), the learner asks for a person, or the message touches a sensitive topic (urgent: routed to the
// counselling team), the chat becomes a ticket carrying the whole transcript, flagged as raised by the chatbot, routed by the A37 routing rules, and the staff reply arrives on that ticket
// — the learner never has to repeat themselves. Sensitive-topic tickets are marked confidential (SUP029) automatically.
import { prisma } from "./prisma.js";
import { audit, fail, notify, activeUsersWithRole } from "./a35-kit.js";
import { chatTranscript } from "./a37-sup-rules.js";
import { createTicket } from "./support-service.js";
import { setConfidential } from "./ticket-privacy-service.js";
export async function escalate(
  actor: { id: string; role: string },
  sessionId: string,
  d: { reason: string; priority: "normal" | "high" | "urgent"; category: string },
) {
  const s =
    (await prisma.supportChatSession.findFirst({ where: { id: sessionId, userId: actor.id } })) ??
    fail(404, "Chat not found.");
  if (s.status === "escalated" && s.ticketId)
    return {
      escalated: true,
      ticketId: s.ticketId,
      reply: "Your chat is already with the support team.",
    };
  const msgs = await prisma.supportChatMessage.findMany({
    where: { sessionId },
    orderBy: { createdAt: "asc" },
    take: 100,
    select: { role: true, body: true, createdAt: true },
  });
  const firstQ = msgs.find((m) => m.role === "user")?.body ?? "Chat with the support assistant";
  const t = (await createTicket(
    { id: actor.id, role: actor.role } as never,
    {
      subject: `Chat: ${firstQ}`.slice(0, 120),
      body: `Handed over from the support chat (${d.reason}).\n\n${chatTranscript(msgs.map((m) => ({ ...m, at: m.createdAt })))}`,
      category: d.category,
      priority: d.priority === "normal" ? undefined : d.priority,
    } as never,
  )) as { id: string };
  await prisma.helpdeskTicket
    .update({
      where: { id: t.id },
      data: { handledByAi: true, ...(d.priority === "urgent" ? { priority: "urgent" } : {}) },
    })
    .catch(() => undefined);
  if (d.reason === "sensitive topic")
    await setConfidential({ id: "system", role: "SUPER_ADMIN" }, t.id, {
      confidential: true,
      allowedUserIds: [],
      reason: "Sensitive topic raised in the support chat",
    }).catch(() => undefined);
  await prisma.supportChatSession.update({
    where: { id: sessionId },
    data: { status: "escalated", ticketId: t.id, escalationReason: d.reason },
  });
  const reply =
    d.priority === "urgent"
      ? "Thank you for telling us. A member of our support team has been alerted and will contact you as soon as possible. If you are in immediate danger, please call the emergency services or the national helpline right now."
      : "I have passed this to the support team with our conversation, so you will not need to repeat yourself. You can follow it under your support tickets.";
  await prisma.supportChatMessage.create({ data: { sessionId, role: "bot", body: reply } });
  if (d.priority === "urgent")
    for (const u of await activeUsersWithRole("COUNSELLOR", 5))
      await notify(u, "Urgent: sensitive support chat", `Ticket ${t.id} needs a counsellor now.`);
  await audit(actor.id, "SUPPORT_CHAT_ESCALATED", "SupportChatSession", sessionId, {
    ticketId: t.id,
    reason: d.reason,
  });
  return { escalated: true, ticketId: t.id, reply };
}
export async function handOverRequest(actor: { id: string; role: string }, sessionId: string) {
  return escalate(actor, sessionId, {
    reason: "asked for a person",
    priority: "normal",
    category: "other",
  });
}
export async function queue(actor: { role: string }) {
  if (!["SUPER_ADMIN", "COUNSELLOR", "REGISTRAR", "ICT_ADMIN"].includes(actor.role))
    return fail(403, "Not allowed.");
  return prisma.supportChatSession.findMany({
    where: { status: "escalated" },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, ticketId: true, escalationReason: true, createdAt: true },
  });
}
