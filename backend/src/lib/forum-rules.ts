// A10 (STU028) — course discussion forums. Before this, any signed-in account could start a topic in, and post to, ANY
// course's forum (no enrolment check on either route), a reply's parent was never checked to be in the same forum, posts had
// no length limit, nobody could remove a post, and posts carried a raw user id instead of who wrote them.
export const MAX_POST_CHARS = 5000;
export const MAX_TOPIC_CHARS = 150;
export const POSTS_PER_MINUTE = 6;
export const STUDENT_TOPICS_PER_DAY = 3;

export type Verdict = { ok: true } | { ok: false; status: 400 | 403 | 404 | 429; message: string };
const bad = (status: 400 | 403 | 404 | 429, message: string): Verdict => ({
  ok: false,
  status,
  message,
});

export function checkTopic(title: string, o: { isStaff: boolean; topicsToday: number }): Verdict {
  const t = title.trim();
  if (t.length < 2) return bad(400, "Give the topic a title of at least 2 characters.");
  if (t.length > MAX_TOPIC_CHARS)
    return bad(400, `Topic titles can be at most ${MAX_TOPIC_CHARS} characters.`);
  if (!o.isStaff && o.topicsToday >= STUDENT_TOPICS_PER_DAY)
    return bad(
      429,
      `You can start ${STUDENT_TOPICS_PER_DAY} topics a day. Reply to an existing topic instead.`,
    );
  return { ok: true };
}

export function checkPost(
  body: string,
  o: {
    forumId: string;
    parent: { forumId: string } | null | undefined;
    parentGiven: boolean;
    postsLastMinute: number;
  },
): Verdict {
  const b = body.trim();
  if (!b) return bad(400, "Write something to post.");
  if (b.length > MAX_POST_CHARS)
    return bad(400, `Posts can be at most ${MAX_POST_CHARS} characters.`);
  if (o.parentGiven && (!o.parent || o.parent.forumId !== o.forumId))
    return bad(404, "The post you are replying to was not found in this topic.");
  if (o.postsLastMinute >= POSTS_PER_MINUTE)
    return bad(429, "You are posting too fast. Wait a moment and try again.");
  return { ok: true };
}

/** Authors may remove their own post only while nobody has replied to it; course staff may remove any post (and its replies). */
export function checkDelete(o: {
  isAuthor: boolean;
  isStaff: boolean;
  replyCount: number;
}): Verdict {
  if (o.isStaff) return { ok: true };
  if (!o.isAuthor) return bad(403, "You can only remove your own posts.");
  if (o.replyCount > 0)
    return bad(
      403,
      "Others have replied to this post, so it can no longer be removed. Ask your trainer if it needs to go.",
    );
  return { ok: true };
}

/** Every post id below `rootId` (inclusive), so a staff removal takes the replies with it instead of orphaning them. */
export function descendantIds(
  posts: { id: string; parentId: string | null }[],
  rootId: string,
): string[] {
  const out = [rootId];
  for (let i = 0; i < out.length; i++)
    for (const p of posts) if (p.parentId === out[i] && !out.includes(p.id)) out.push(p.id);
  return out;
}

export type AuthorInfo = { name: string; staff: boolean };
/** What the screen gets for one post: a name instead of an id, whether it is the viewer's own, and whether staff wrote it. */
export function postView(
  p: { id: string; body: string; parentId: string | null; createdAt: Date; authorId: string },
  authors: Map<string, AuthorInfo>,
  viewerId: string,
) {
  const a = authors.get(p.authorId);
  return {
    id: p.id,
    body: p.body,
    parentId: p.parentId,
    createdAt: p.createdAt,
    authorName: a?.name ?? "Former member",
    authorIsStaff: !!a?.staff,
    mine: p.authorId === viewerId,
  };
}

// A14 (COL005) — threaded order. Replies sit directly under the post they answer (oldest first at each level), each with a
// depth for indenting (capped so a long chain stays readable). A reply whose parent is no longer in the list (removed, or
// older than the 500 loaded) is shown as a top-level post instead of vanishing.
export const MAX_DISPLAY_DEPTH = 4;
export function threadOrder<T extends { id: string; parentId: string | null; createdAt: Date }>(
  posts: T[],
): (T & { depth: number })[] {
  const ids = new Set(posts.map((p) => p.id));
  const kids = new Map<string | null, T[]>();
  for (const p of [...posts].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    const key = p.parentId && ids.has(p.parentId) && p.parentId !== p.id ? p.parentId : null;
    kids.set(key, [...(kids.get(key) ?? []), p]);
  }
  const out: (T & { depth: number })[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    for (const p of kids.get(parent) ?? []) {
      if (seen.has(p.id)) continue; // a cycle can't happen through the API, but never loop on bad data
      seen.add(p.id);
      out.push({ ...p, depth: Math.min(depth, MAX_DISPLAY_DEPTH) });
      walk(p.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}
