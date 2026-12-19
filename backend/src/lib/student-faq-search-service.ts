// A46 AI097 — AI-powered student FAQ search: searches published support articles with synonyms for common college words (fees, exam, password, certificate…), typo tolerance and title weighting, in the student's language where articles exist; logs each search and whether the top answer helped so unanswered questions can be found.
import * as K from "./a46-ai-kit.js";
import { faqSearch, type SupportArticleLite } from "./a46-ai2-rules.js";
import { detectLanguage } from "./a46-ai-rules.js";

export async function search(
  actor: K.Actor | null,
  query: string,
  opts: { category?: string; limit?: number } = {},
) {
  const q = query.trim();
  if (q.length < 2) return K.fail(400, "Type at least two characters.");
  if (q.length > 200) return K.fail(400, "Keep the search under 200 characters.");
  const arts: SupportArticleLite[] = await K.prisma.supportArticle.findMany({
    where: { published: true, ...(opts.category ? { category: opts.category } : {}) },
    select: { id: true, title: true, body: true, category: true },
    take: 500,
  });
  const lang = detectLanguage(q).lang;
  const hits = faqSearch(arts, q, K.bounded(opts.limit, 5, 1, 15));
  const log = await K.prisma.a46FaqSearch.create({
    data: {
      userId: actor?.id ?? null,
      query: q,
      lang,
      hits: hits.length,
      topArticleId: hits[0]?.id ?? null,
    },
  });
  if (hits[0])
    await K.prisma.supportArticle
      .update({ where: { id: hits[0].id }, data: { views: { increment: 1 } } })
      .catch(() => undefined);
  return {
    searchId: log.id,
    results: hits.map((h) => ({
      id: h.id,
      title: h.title,
      category: h.type,
      snippet: h.snippet,
      score: h.score,
    })),
    message: hits.length ? null : "No help article matched. You can ask the support desk.",
  };
}
export async function helpful(actor: K.Actor, searchId: string, yes: boolean) {
  const r = await K.prisma.a46FaqSearch.findUnique({ where: { id: searchId } });
  if (!r || (r.userId && r.userId !== actor.id)) return K.fail(404, "Search not found.");
  if (r.topArticleId)
    await K.prisma.supportArticle
      .update({
        where: { id: r.topArticleId },
        data: yes ? { helpful: { increment: 1 } } : { notHelpful: { increment: 1 } },
      })
      .catch(() => undefined);
  return K.prisma.a46FaqSearch.update({ where: { id: searchId }, data: { helpful: yes } });
}
export async function gaps(actor: K.Actor, days = 30) {
  if (!["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "QA_OFFICER", "PRINCIPAL"].includes(actor.role))
    return K.fail(403, "Not for your role.");
  const since = new Date(Date.now() - K.bounded(days, 30, 1, 365) * 86_400_000);
  const rows = await K.prisma.a46FaqSearch.findMany({
    where: { createdAt: { gte: since }, OR: [{ hits: 0 }, { helpful: false }] },
    select: { query: true, hits: true, helpful: true },
    take: 3000,
  });
  const m = new Map<string, number>();
  for (const r of rows) {
    const k = r.query.toLowerCase();
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()]
    .map(([query, count]) => ({ query, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 30);
}
