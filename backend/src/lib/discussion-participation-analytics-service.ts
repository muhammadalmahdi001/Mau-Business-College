// A41 ANA009 — discussion participation analytics for one course: who posts, who replies, who is silent, how concentrated the conversation is and how it moves week by week. Names go to staff who teach or oversee the course only.
import { prisma } from "./prisma.js";
import { participation, type Post } from "./a41-ana-rules.js";
import { courseIdsFor, enrolledUsers, table } from "./analytics-report-kit.js";
import type { Actor } from "./a41-kit.js";
export async function report(actor: Actor, courseId: string, days = 30, now = new Date()) {
  await courseIdsFor(actor, courseId);
  const [people, forums] = await Promise.all([
    enrolledUsers(courseId),
    prisma.forum.findMany({ where: { courseId }, select: { id: true } }),
  ]);
  const posts = await prisma.forumPost.findMany({
    where: {
      forumId: { in: forums.map((f) => f.id) },
      createdAt: { gte: new Date(now.getTime() - Math.min(Math.max(days, 1), 365) * 86_400_000) },
    },
    select: { authorId: true, parentId: true, createdAt: true, body: true },
    take: 50000,
  });
  const r = participation(
      posts.map(
        (p): Post => ({
          authorId: p.authorId,
          parentId: p.parentId,
          createdAt: p.createdAt,
          words: p.body.trim().split(/\s+/).filter(Boolean).length,
        }),
      ),
      people.map((p) => p.userId),
      now,
      days,
    ),
    name = new Map(people.map((p) => [p.userId, p.fullName]));
  return {
    courseId,
    days,
    forums: forums.length,
    ...r,
    rows: r.rows.map((x) => ({ ...x, student: name.get(x.userId) ?? "" })),
  };
}
export async function asTable(actor: Actor, courseId: string, days = 30) {
  const r = await report(actor, courseId, days);
  return table(
    "participation",
    "Discussion participation",
    [
      { key: "student", label: "Learner" },
      { key: "posts", label: "Posts" },
      { key: "replies", label: "Replies" },
      { key: "startedThreads", label: "Threads started" },
      { key: "words", label: "Words" },
      { key: "band", label: "Band" },
    ],
    r.rows,
    `Last ${days} days. Participation rate ${r.participationRate}%; ${r.bands.silent} learners have not posted.`,
  );
}
