// A39 ONB015 — searchable help centre. One search over help articles (tutorials, guides, policy pages, videos, downloads), FAQ entries and troubleshooting flows, ranked by where the words match (title above summary above body), limited to what the reader's role may see, with a snippet showing the match. Searches that find nothing are counted so staff can see what is missing (gaps()).
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { scoreText, snippet, tokens, visibleTo } from "./a39-onb-rules.js";
import { faqRelevant } from "./a39-onb-rules.js";
type Actor = { id: string; role: string };
const misses = new Map<string, number>();
const STAFF = ["SUPER_ADMIN", "QA_OFFICER", "ICT_ADMIN", "COUNSELLOR", "REGISTRAR"];
export async function search(user: Actor, q: string, limit = 20) {
  const query = q.trim().slice(0, 120);
  if (tokens(query).length === 0) return fail(400, "Type at least one word to search for.");
  const [arts, faqs, flows] = await Promise.all([
    prisma.helpArticle.findMany({ where: { status: "published" }, take: 500 }),
    prisma.faqEntry.findMany({ where: { published: true }, take: 500 }),
    prisma.troubleshootFlow.findMany({ where: { published: true }, take: 100 }),
  ]);
  const hits = [
    ...arts
      .filter((a) => visibleTo({ audience: a.audience as string[] }, user.role))
      .map((a) => ({
        type: a.kind,
        slug: a.slug,
        title: a.title,
        text: a.summary,
        score: scoreText(query, {
          title: a.title,
          summary: a.summary,
          body: a.body,
          extra: (a.steps as string[]).join(" "),
        }),
        body: a.body,
      })),
    ...faqs
      .filter((f) => faqRelevant(f.category, user.role))
      .map((f) => ({
        type: "faq",
        slug: f.id,
        title: f.question,
        text: f.answer.slice(0, 160),
        score: scoreText(query, { title: f.question, body: f.answer }) + (f.pinned ? 1 : 0),
        body: f.answer,
      })),
    ...flows.map((f) => ({
      type: "troubleshooting_flow",
      slug: f.slug,
      title: f.title,
      text: `Guided steps for ${f.category} problems`,
      score: scoreText(query, { title: f.title, extra: f.category }),
      body: f.title,
    })),
  ]
    .filter((h) => h.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.min(limit, 50));
  if (!hits.length) {
    const k = tokens(query).sort().join(" ");
    misses.set(k, (misses.get(k) ?? 0) + 1);
    if (misses.size > 500) misses.delete(misses.keys().next().value as string);
  }
  return {
    query,
    count: hits.length,
    results: hits.map((h) => ({
      type: h.type,
      slug: h.slug,
      title: h.title,
      snippet: snippet(h.body || h.text, query),
    })),
  };
}
export const gaps = (actor: { role: string }) =>
  STAFF.includes(actor.role)
    ? [...misses.entries()]
        .map(([terms, count]) => ({ terms, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 25)
    : fail(403, "Not allowed.");
