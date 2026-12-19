// A46 AI042 — AI-assisted student support responses: a student's question is matched to published support articles; sensitive topics (safety, harassment, discrimination, legal) and weak matches go straight to staff; otherwise a reply is drafted from the matching articles (AI-written when available, and rejected if it states figures the articles do not contain). Every reply is logged and the student can ask for a person.
import * as K from "./a46-ai-kit.js";
import * as consent from "./student-ai-consent-settings-service.js";
import {
  supportAnswer,
  supportPrompt,
  checkSupportReply,
  type SupportArticleLite,
} from "./a46-ai2-rules.js";

const articles = async (): Promise<SupportArticleLite[]> =>
  await K.prisma.supportArticle.findMany({
    where: { published: true },
    select: { id: true, title: true, body: true, category: true },
    take: 500,
  });
export async function ask(
  actor: K.Actor,
  question: string,
  opts: { useAi?: boolean } = {},
  askFn?: K.Ask,
) {
  const q = question.trim();
  if (q.length < 5) return K.fail(400, "Tell us a little more about your question.");
  if (q.length > 1500) return K.fail(400, "Keep the question under 1,500 characters.");
  const arts = await articles();
  const base = supportAnswer(arts, q);
  let reply = base.reply;
  let method: "articles" | "ai" = "articles";
  let disclosure: string | null = null;
  if (
    !base.escalate &&
    opts.useAi &&
    (await consent.decide(actor.id, "support_assistant")).allowed
  ) {
    try {
      const top = arts.filter((a) => base.sources.some((s) => s.id === a.id));
      const p = supportPrompt(q, top);
      const out = await K.callModel({
        actor,
        code: "AI042",
        feature: "practice-generator",
        system: p.system,
        prompt: p.prompt,
        maxTokens: 500,
        contentType: "support_reply",
        ask: askFn,
        personalised: true,
        screenInput: q,
      });
      const bad = checkSupportReply(
        out.text,
        top.map((a) => a.body),
      );
      if (!bad) {
        reply = out.text.trim();
        method = "ai";
        disclosure = out.disclosure;
      }
    } catch {
      /* keep the article reply */
    }
  }
  const row = await K.prisma.a46SupportReply.create({
    data: {
      userId: actor.id,
      question: q.slice(0, 1500),
      reply,
      sources: K.j(base.sources),
      confidence: base.confidence,
      status: base.escalate ? "escalated" : "drafted",
      escalatedTo: base.escalate ? "support_desk" : null,
    },
  });
  if (base.escalate)
    for (const id of await K.aiAdminIds())
      await K.notify(
        id,
        "Student question needs a person",
        base.reason ?? "A support question needs a reply.",
      );
  return {
    id: row.id,
    escalated: base.escalate,
    reason: base.reason,
    reply,
    sources: base.sources,
    confidence: base.confidence,
    method,
    disclosure,
  };
}
export async function escalate(actor: K.Actor, id: string) {
  const r = await K.prisma.a46SupportReply.findUnique({ where: { id } });
  if (!r || r.userId !== actor.id) return K.fail(404, "Not found.");
  if (r.status === "escalated") return r;
  return K.prisma.a46SupportReply.update({
    where: { id },
    data: { status: "escalated", escalatedTo: "support_desk" },
  });
}
export async function queue(actor: K.Actor) {
  if (
    ![
      "SUPER_ADMIN",
      "ICT_ADMIN",
      "REGISTRAR",
      "COUNSELLOR",
      "PRINCIPAL",
      "DEPUTY_PRINCIPAL",
    ].includes(actor.role)
  )
    return K.fail(403, "For support staff.");
  return K.prisma.a46SupportReply.findMany({
    where: { status: "escalated" },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
}
export async function close(actor: K.Actor, id: string) {
  await queue(actor);
  return K.prisma.a46SupportReply.update({
    where: { id },
    data: { status: "closed", reviewerId: actor.id },
  });
}
