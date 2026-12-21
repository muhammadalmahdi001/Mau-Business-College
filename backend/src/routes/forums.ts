import { statesFor, displayBody, threadLockedFor } from "../lib/forum-moderation-service.js"; // A34 TRN027
import { Router } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, AuthedRequest } from "../middleware/auth.js";
import { canAccessCourseContent, canViewCourseAsStaff, courseGate } from "../lib/course-access.js";
import { namesForUsers } from "../lib/user-names.js";
import { courseAudienceUserIds } from "../lib/course-announcement-service.js";
import {
  checkDelete,
  checkPost,
  checkTopic,
  descendantIds,
  postView,
  threadOrder,
  type AuthorInfo,
} from "../lib/forum-rules.js"; // A10

export const forumsRouter = Router();

async function authorsOf(userIds: string[]): Promise<Map<string, AuthorInfo>> {
  // A14 (COL004): staff who are neither trainers nor students (heads, registrar, admins) show their name, not "Former member".
  return namesForUsers(userIds);
}

forumsRouter.get("/course/:courseId", requireAuth, async (req: AuthedRequest, res) => {
  if (!(await courseGate(req, res, req.params.courseId))) return;
  const forums = await prisma.forum.findMany({
    where: { courseId: req.params.courseId },
    include: { posts: { orderBy: { createdAt: "desc" }, take: 500 } }, // newest 500 per topic; shown oldest first below
    orderBy: { createdAt: "asc" },
  });
  const authors = await authorsOf(forums.flatMap((f) => f.posts.map((p) => p.authorId)));
  const staff = await canViewCourseAsStaff(req.user!, req.params.courseId);
  const mine = new Set(
    (
      await prisma.forumSubscription.findMany({
        where: { userId: req.user!.id, forumId: { in: forums.map((f) => f.id) } },
        select: { forumId: true },
      })
    ).map((x) => x.forumId),
  );
  // A14: posts come back in thread order with a depth (replies under the post they answer), and whether the viewer follows the topic.
  const modState = await statesFor(forums.flatMap((f) => f.posts.map((p) => p.id))); // A34 TRN027
  res.json(
    forums.map((f) => ({
      id: f.id,
      title: f.title,
      createdAt: f.createdAt,
      canModerate: staff,
      subscribed: mine.has(f.id),
      posts: threadOrder(f.posts).map((p) => {
        const v = postView(p, authors, req.user!.id);
        const st = modState.get(p.id) ?? { hidden: false, locked: false };
        return {
          ...v,
          body:
            displayBody(v.body, st.hidden, staff, v.mine) ??
            "[This post was hidden by a moderator]",
          hidden: st.hidden,
          locked: st.locked,
          depth: p.depth,
        };
      }),
    })),
  );
});

const forumSchema = z.object({ courseId: z.string(), title: z.string() });

forumsRouter.post("/", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = forumSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Invalid forum." });
  // A10 — only people who can open the course may start a topic in it
  if (!(await canAccessCourseContent(req.user!, parsed.data.courseId)))
    return res.status(404).json({ message: "Course not found.", code: "NOT_FOUND" });
  const staff = await canViewCourseAsStaff(req.user!, parsed.data.courseId);
  // Forum has no author column, so each topic start is recorded in the audit log and the daily cap counts those rows.
  const topicsToday = staff
    ? 0
    : await prisma.auditLog.count({
        where: {
          userId: req.user!.id,
          action: "FORUM_TOPIC_STARTED",
          createdAt: { gte: new Date(Date.now() - 24 * 3600_000) },
        },
      });
  const v = checkTopic(parsed.data.title, { isStaff: staff, topicsToday });
  if (!v.ok) return res.status(v.status).json({ message: v.message });
  const forum = await prisma.forum.create({
    data: { courseId: parsed.data.courseId, title: parsed.data.title.trim() },
  });
  await prisma.auditLog
    .create({
      data: {
        userId: req.user!.id,
        action: "FORUM_TOPIC_STARTED",
        entityType: "Forum",
        entityId: forum.id,
      },
    })
    .catch(() => undefined);
  res.status(201).json(forum);
});

const postSchema = z.object({
  forumId: z.string(),
  body: z.string(),
  parentId: z.string().optional(),
});

forumsRouter.post("/posts", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = postSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Write something to post." });
  const forum = await prisma.forum.findUnique({
    where: { id: parsed.data.forumId },
    select: { id: true, courseId: true },
  });
  // A10 — the forum must exist and belong to a course this person can open; a stranger learns nothing about it
  if (!forum || !(await canAccessCourseContent(req.user!, forum.courseId)))
    return res.status(404).json({ message: "Topic not found.", code: "NOT_FOUND" });
  const parent = parsed.data.parentId
    ? await prisma.forumPost.findUnique({
        where: { id: parsed.data.parentId },
        select: { forumId: true },
      })
    : null;
  const postsLastMinute = await prisma.forumPost.count({
    where: { authorId: req.user!.id, createdAt: { gte: new Date(Date.now() - 60_000) } },
  });
  const v = checkPost(parsed.data.body, {
    forumId: forum.id,
    parent,
    parentGiven: !!parsed.data.parentId,
    postsLastMinute,
  });
  if (!v.ok) return res.status(v.status).json({ message: v.message });
  if (await threadLockedFor(parsed.data.parentId))
    return res
      .status(423)
      .json({ message: "This thread has been locked by a moderator.", code: "THREAD_LOCKED" }); // A34 TRN027
  parsed.data.body = parsed.data.body.trim();
  const post = await prisma.forumPost.create({
    data: { ...parsed.data, authorId: req.user!.id },
  });
  // Batch 77 — COM009 / A14 (COL005, COL007): tell everyone subscribed to this forum (except the author), and the author of the
  // post being answered, at most one notice per forum per hour each. Only people who can still follow this course are told —
  // a student who has since withdrawn used to keep getting posts from a course they had left.
  void (async () => {
    const [subs, parentAuthor, forumRow, audience] = await Promise.all([
      prisma.forumSubscription.findMany({
        where: { forumId: parsed.data.forumId, userId: { not: req.user!.id } },
        select: { userId: true },
      }),
      parsed.data.parentId
        ? prisma.forumPost.findUnique({
            where: { id: parsed.data.parentId },
            select: { authorId: true },
          })
        : null,
      prisma.forum.findUnique({ where: { id: parsed.data.forumId }, select: { title: true } }),
      courseAudienceUserIds(forum.courseId),
    ]);
    const inAudience = new Set(audience);
    const name = forumRow?.title ?? "forum";
    const body = parsed.data.body.slice(0, 160);
    const items = new Map<string, { userId: string; title: string; body: string }>();
    for (const x of subs)
      if (inAudience.has(x.userId))
        items.set(x.userId, { userId: x.userId, title: `New post in ${name}`.slice(0, 120), body });
    if (
      parentAuthor &&
      parentAuthor.authorId !== req.user!.id &&
      inAudience.has(parentAuthor.authorId)
    ) {
      items.set(parentAuthor.authorId, {
        userId: parentAuthor.authorId,
        title: `New reply to your post in ${name}`.slice(0, 120),
        body,
      });
    }
    if (!items.size) return;
    const { notifyOnce } = await import("../lib/reminder-jobs.js");
    await notifyOnce([...items.values()], "announcement", 0.04);
  })().catch(() => undefined);
  res.status(201).json(post);
});

// A10 (STU028) — remove a post. Authors may remove their own while it has no replies; course staff may remove any (replies go with it).
forumsRouter.delete("/posts/:id", requireAuth, async (req: AuthedRequest, res) => {
  const post = await prisma.forumPost.findUnique({
    where: { id: req.params.id },
    include: { forum: { select: { courseId: true } } },
  });
  if (!post || !(await canAccessCourseContent(req.user!, post.forum.courseId)))
    return res.status(404).json({ message: "Post not found.", code: "NOT_FOUND" });
  const all = await prisma.forumPost.findMany({
    where: { forumId: post.forumId },
    select: { id: true, parentId: true },
  });
  const ids = descendantIds(all, post.id);
  const v = checkDelete({
    isAuthor: post.authorId === req.user!.id,
    isStaff: await canViewCourseAsStaff(req.user!, post.forum.courseId),
    replyCount: ids.length - 1,
  });
  if (!v.ok) return res.status(v.status === 403 ? 403 : 400).json({ message: v.message });
  await prisma.forumPost.deleteMany({ where: { id: { in: ids } } });
  res.status(204).send();
});
