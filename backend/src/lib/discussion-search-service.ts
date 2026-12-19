// A41 SRCH006 — discussion search across forum threads and replies in the caller's courses; shows the thread, author role and a snippet, hides posts from forums the caller cannot reach.
import { prisma } from "./prisma.js";
import {
  cleanQuery,
  normalize,
  scoreEntry,
  snippet,
  tokenize,
  type Entry,
} from "./a41-srch-rules.js";
import { loadSynonyms, loadWeights } from "./search-engine-kit.js";
import { fail, scopeOf, pageOf, type Actor } from "./a41-kit.js";
export async function search(
  actor: Actor,
  o: { q: string; courseId?: string; from?: Date; to?: Date; repliesOnly?: boolean; page?: number },
) {
  const { q, problem } = cleanQuery(o.q);
  if (problem) return fail(400, problem);
  const scope = await scopeOf(actor),
    tokens = tokenize(q);
  if (o.courseId && !scope.all && !scope.courseIds.includes(o.courseId))
    return fail(403, "That course is not one of yours.");
  const forums = await prisma.forum.findMany({
    where: scope.all
      ? o.courseId
        ? { courseId: o.courseId }
        : {}
      : { courseId: o.courseId ?? { in: scope.courseIds } },
    select: { id: true, title: true, courseId: true },
    take: 500,
  });
  const fmap = new Map(forums.map((f) => [f.id, f]));
  const posts = forums.length
    ? await prisma.forumPost.findMany({
        where: {
          forumId: { in: [...fmap.keys()] },
          ...(o.repliesOnly ? { parentId: { not: null } } : {}),
          ...(o.from || o.to
            ? { createdAt: { ...(o.from ? { gte: o.from } : {}), ...(o.to ? { lte: o.to } : {}) } }
            : {}),
        },
        orderBy: { createdAt: "desc" },
        take: 2500,
      })
    : [];
  const [syn, weights] = await Promise.all([loadSynonyms(), loadWeights()]),
    now = new Date();
  const scored = posts
      .map((p) => {
        const f = fmap.get(p.forumId)!;
        return {
          p,
          f,
          s: scoreEntry(
            {
              kind: "discussion",
              refId: p.id,
              courseId: f.courseId,
              title: f.title,
              body: p.body,
              keywords: "",
              visibility: "enrolled",
              updatedAt: p.createdAt,
            } as Entry,
            tokens,
            syn,
            weights,
            now,
            normalize(q),
          ),
        };
      })
      .filter((x) => x.s)
      .sort((a, b) => b.s!.score - a.s!.score || b.p.createdAt.getTime() - a.p.createdAt.getTime()),
    pg = pageOf(o.page, 20);
  const authors = new Map(
    (
      await prisma.user.findMany({
        where: {
          id: {
            in: [...new Set(scored.slice(pg.skip, pg.skip + pg.take).map((x) => x.p.authorId))],
          },
        },
        select: { id: true, role: true },
      })
    ).map((u) => [u.id, u.role]),
  );
  return {
    q,
    total: scored.length,
    page: pg.page,
    results: scored
      .slice(pg.skip, pg.skip + pg.take)
      .map(({ p, f, s }) => ({
        postId: p.id,
        forumId: f.id,
        forum: f.title,
        courseId: f.courseId,
        isReply: !!p.parentId,
        authorRole: authors.get(p.authorId) ?? null,
        mine: p.authorId === actor.id,
        snippet: snippet(p.body, s!.matched),
        postedAt: p.createdAt,
        score: s!.score,
      })),
  };
}
