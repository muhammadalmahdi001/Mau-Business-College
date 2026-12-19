// A44 COL009 — searchable discussions: ranked search over the posts a learner may see (topic access, hidden posts and anonymous authors respected), with highlighted snippets.
import { prisma } from "./prisma.js";
import { searchScore, snippet } from "./a44-col-rules.js";
import { fail, mustOpenCourse, teachesCourse, audienceOf, namesOf, type Actor } from "./a44-kit.js";
import * as access from "./restricted-discussion-access-service.js";

export async function search(
  actor: Actor,
  courseId: string,
  q: string,
  o: { topicId?: string; authorId?: string; from?: Date; to?: Date; limit?: number } = {},
) {
  if (q.trim().length < 2) fail(400, "Type at least 2 characters to search.");
  await mustOpenCourse(actor, courseId);
  const isStaff = await teachesCourse(actor, courseId);
  const who = await audienceOf(actor);
  const topics = await prisma.a44Topic.findMany({
    where: { courseId, ...(o.topicId ? { id: o.topicId } : {}) },
    take: 300,
  });
  const open = topics.filter((t) => isStaff || access.decide(t.restrictedTo, who).ok);
  const byTopic = new Map(open.map((t) => [t.id, t]));
  const metas = await prisma.a44PostMeta.findMany({
    where: { topicId: { in: open.map((t) => t.id) }, ...(isStaff ? {} : { hidden: false }) },
    take: 3000,
  });
  const metaOf = new Map(metas.map((m) => [m.postId, m]));
  const posts = await prisma.forumPost.findMany({
    where: {
      id: { in: metas.map((m) => m.postId) },
      ...(o.authorId ? { authorId: o.authorId } : {}),
      ...(o.from || o.to
        ? { createdAt: { ...(o.from ? { gte: o.from } : {}), ...(o.to ? { lte: o.to } : {}) } }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 3000,
  });
  const now = Date.now();
  const hits = posts
    .map((p) => {
      const m = metaOf.get(p.id)!;
      const t = byTopic.get(m.topicId ?? "")!;
      const score = searchScore(
        q,
        p.body,
        (now - p.createdAt.getTime()) / 86_400_000,
        t.title.toLowerCase().includes(q.toLowerCase()),
      );
      return { p, m, t, score };
    })
    .filter((h) => h.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.min(o.limit ?? 25, 100));
  const names = await namesOf(hits.map((h) => h.p.authorId));
  return {
    query: q,
    count: hits.length,
    results: hits.map((h) => ({
      postId: h.p.id,
      topicId: h.t.id,
      topic: h.t.title,
      author: h.m.anonymous ? (h.m.alias ?? "Anonymous") : (names.get(h.p.authorId) ?? "A member"),
      snippet: snippet(h.p.body, q),
      score: h.score,
      at: h.p.createdAt,
    })),
  };
}
