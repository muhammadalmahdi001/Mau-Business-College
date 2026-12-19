// A44 COL017 — peer interaction analytics: who replies to whom in a course discussion, how evenly posting is spread (Gini), which learners are isolated, and how connected the class is.
import { prisma } from "./prisma.js";
import { interactionStats } from "./a44-col-rules.js";
import { mustTeachCourse, enrolledUserIds, namesOf, type Actor } from "./a44-kit.js";

export async function course(actor: Actor, courseId: string, topicId?: string) {
  await mustTeachCourse(actor, courseId);
  const topics = await prisma.a44Topic.findMany({
    where: { courseId, ...(topicId ? { id: topicId } : {}) },
    select: { id: true },
    take: 300,
  });
  const metas = await prisma.a44PostMeta.findMany({
    where: { topicId: { in: topics.map((t) => t.id) }, hidden: false },
    select: { postId: true },
    take: 5000,
  });
  const posts = await prisma.forumPost.findMany({
    where: { id: { in: metas.map((m) => m.postId) } },
    select: { id: true, authorId: true, parentId: true },
    take: 5000,
  });
  const members = await enrolledUserIds(courseId);
  const st = interactionStats(posts, members);
  const names = await namesOf(members);
  const label = st.gini < 0.25 ? "even" : st.gini < 0.5 ? "somewhat uneven" : "dominated by a few";
  return {
    posts: posts.length,
    participants: new Set(posts.map((p) => p.authorId)).size,
    enrolled: members.length,
    gini: st.gini,
    balance: label,
    density: st.density,
    reciprocalPairs: st.reciprocal,
    isolated: st.isolated.map((u) => ({ userId: u, name: names.get(u) ?? "Learner" })),
    learners: st.rows
      .map((r) => ({ ...r, name: names.get(r.userId) ?? "Learner" }))
      .sort((a, b) => b.posts - a.posts),
  };
}
export async function mine(actor: Actor, courseId: string) {
  const c = await (async () => {
    const topics = await prisma.a44Topic.findMany({
      where: { courseId },
      select: { id: true },
      take: 300,
    });
    const metas = await prisma.a44PostMeta.findMany({
      where: { topicId: { in: topics.map((t) => t.id) }, hidden: false },
      select: { postId: true },
      take: 5000,
    });
    const posts = await prisma.forumPost.findMany({
      where: { id: { in: metas.map((m) => m.postId) } },
      select: { id: true, authorId: true, parentId: true },
      take: 5000,
    });
    return interactionStats(posts, [actor.id, ...new Set(posts.map((p) => p.authorId))]);
  })();
  const me = c.rows.find((r) => r.userId === actor.id);
  return {
    posts: me?.posts ?? 0,
    repliesReceived: me?.repliesReceived ?? 0,
    repliesGiven: me?.repliesGiven ?? 0,
  };
}
