// A37 SUP025 — support chatbot. A learner chats with an assistant that answers ONLY from the college's own published FAQs and knowledge-base articles (keyword scoring with a confidence
// threshold — no outside model, so answers are traceable to a source and cannot be invented). Each reply names its source; below the threshold the assistant says it could not find an answer.
// Two misses, a request for a person, or a sensitive topic hand over to a human (SUP026).
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { botAnswer, chatMessageProblem, escalationDecision, type Doc } from "./a37-sup-rules.js";
import { escalate } from "./chat-escalation-service.js";
async function docs(): Promise<Doc[]> {
  const faqs = await prisma.faqEntry.findMany({
      where: { published: true },
      select: { id: true, question: true, answer: true },
      take: 500,
    }),
    arts = await prisma.supportArticle.findMany({
      where: { published: true },
      select: { id: true, title: true, body: true },
      take: 500,
    });
  return [
    ...faqs.map((f): Doc => ({ id: f.id, title: f.question, body: f.answer, kind: "faq" })),
    ...arts.map((a): Doc => ({ id: a.id, title: a.title, body: a.body, kind: "article" })),
  ];
}
export async function open(actor: { id: string }) {
  if (await (await import("./ai-disclosure-service.js")).optedOut(actor.id, "support.chatbot"))
    return fail(
      403,
      "You have opted out of the automated assistant. Please raise a support ticket and a person will reply.",
    );
  const s = await prisma.supportChatSession.create({ data: { userId: actor.id } });
  const m = await prisma.supportChatMessage.create({
    data: {
      sessionId: s.id,
      role: "bot",
      body: 'Hello! I can answer questions from the college\'s FAQs and help guides. Ask me anything, or type "person" to reach the support team.',
    },
  });
  return { sessionId: s.id, greeting: m.body };
}
export async function say(actor: { id: string; role: string }, sessionId: string, text: string) {
  const s =
    (await prisma.supportChatSession.findFirst({ where: { id: sessionId, userId: actor.id } })) ??
    fail(404, "Chat not found.");
  if (s.status !== "open")
    return fail(
      409,
      s.status === "escalated"
        ? "This chat was handed to the support team; they will reply on your ticket."
        : "This chat is closed.",
    );
  const bad = chatMessageProblem(text);
  if (bad) return fail(400, bad);
  await prisma.supportChatMessage.create({ data: { sessionId, role: "user", body: text.trim() } });
  const ans = botAnswer(text, await docs()),
    misses = ans.doc ? 0 : s.misses + 1;
  const dec = escalationDecision({ confidence: ans.confidence, consecutiveMisses: misses, text });
  if (dec.escalate) return escalate(actor, sessionId, dec);
  const reply = ans.doc
    ? `${ans.doc.body}\n\n(Source: ${ans.doc.kind === "faq" ? "FAQ" : "help article"} — ${ans.doc.title})`
    : 'I could not find an answer to that in the college guides. Could you rephrase it, or type "person" to talk to the support team?';
  await prisma.supportChatMessage.create({
    data: {
      sessionId,
      role: "bot",
      body: reply,
      sourceRef: ans.doc ? `${ans.doc.kind}:${ans.doc.id}` : null,
      confidence: ans.confidence,
    },
  });
  await prisma.supportChatSession.update({ where: { id: sessionId }, data: { misses } });
  return {
    reply,
    source: ans.doc ? { kind: ans.doc.kind, id: ans.doc.id, title: ans.doc.title } : null,
    confidence: ans.confidence,
    askFeedback: !!ans.doc,
  };
}
export async function transcript(actor: { id: string }, sessionId: string) {
  await prisma.supportChatSession
    .findFirstOrThrow({ where: { id: sessionId, userId: actor.id } })
    .catch(() => fail(404, "Chat not found."));
  return prisma.supportChatMessage.findMany({
    where: { sessionId },
    orderBy: { createdAt: "asc" },
    take: 200,
    select: { role: true, body: true, createdAt: true },
  });
}
export async function close(actor: { id: string }, sessionId: string, now = new Date()) {
  await prisma.supportChatSession.updateMany({
    where: { id: sessionId, userId: actor.id, status: "open" },
    data: { status: "closed", closedAt: now },
  });
  return { closed: true };
}
