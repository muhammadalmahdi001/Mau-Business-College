// A44 COL010 — forum moderation: hide or restore posts, lock or pin topics, warn authors; every action is logged and the queue shows hidden posts and open reports for the course.
import { prisma } from "./prisma.js";
import { MOD_ACTIONS } from "./a44-col-rules.js";
import { fail, audit, notify, topicCtx, mustTeachCourse, namesOf, type Actor } from "./a44-kit.js";

export async function act(
  actor: Actor,
  target: { postId?: string; topicId?: string },
  action: string,
  reason?: string,
) {
  if (!(MOD_ACTIONS as readonly string[]).includes(action)) fail(400, "Unknown moderation action.");
  const needsReason = ["hide", "remove", "warn", "lock_topic"].includes(action);
  if (needsReason && (reason ?? "").trim().length < 5)
    fail(400, "Give a short reason (5 characters or more).");
  let topicId = target.topicId;
  let post = null as null | { id: string; authorId: string };
  if (target.postId) {
    const p = await prisma.forumPost.findUnique({
      where: { id: target.postId },
      select: { id: true, authorId: true },
    });
    const m = p ? await prisma.a44PostMeta.findUnique({ where: { postId: p.id } }) : null;
    if (!p || !m?.topicId) return fail(404, "Post not found.");
    post = p;
    topicId = m.topicId;
  }
  if (!topicId) return fail(400, "Name a post or a topic.");
  const t = await topicCtx(topicId);
  await mustTeachCourse(actor, t.courseId);
  if (["hide", "unhide", "remove", "warn"].includes(action) && !post)
    fail(400, "That action needs a post.");
  if (action === "hide" || action === "remove")
    await prisma.a44PostMeta.update({
      where: { postId: post!.id },
      data: { hidden: true, hiddenReason: reason ?? null, hiddenById: actor.id },
    });
  if (action === "unhide")
    await prisma.a44PostMeta.update({
      where: { postId: post!.id },
      data: { hidden: false, hiddenReason: null, hiddenById: null },
    });
  if (action === "remove")
    await prisma.forumPost.update({
      where: { id: post!.id },
      data: { body: "[removed by a moderator]" },
    });
  if (action === "lock_topic" || action === "unlock_topic")
    await prisma.a44Topic.update({
      where: { id: t.id },
      data: { locked: action === "lock_topic" },
    });
  if (action === "pin" || action === "unpin")
    await prisma.a44Topic.update({ where: { id: t.id }, data: { pinned: action === "pin" } });
  if (post && (action === "hide" || action === "remove" || action === "warn"))
    await notify(
      post.authorId,
      action === "warn" ? "Moderator warning" : "A post of yours was hidden",
      `${reason} (topic: ${t.title})`,
    );
  await prisma.forumModerationAction.create({
    data: {
      forumId: t.forumId,
      postId: post?.id ?? `topic:${t.id}`,
      action,
      reason: reason ?? null,
      actorId: actor.id,
    },
  });
  await audit(
    actor.id,
    `col.moderation.${action}`,
    post ? "ForumPost" : "A44Topic",
    post?.id ?? t.id,
    { reason },
  );
  return { ok: true, action, topicId: t.id, postId: post?.id ?? null };
}
export async function queue(actor: Actor, courseId: string) {
  await mustTeachCourse(actor, courseId);
  const topics = await prisma.a44Topic.findMany({
    where: { courseId },
    select: { id: true, title: true, forumId: true },
    take: 300,
  });
  const hiddenMeta = await prisma.a44PostMeta.findMany({
    where: { topicId: { in: topics.map((t) => t.id) }, hidden: true },
    take: 200,
  });
  const reports = await prisma.a44CaseReport.findMany({
    where: { courseId, status: { in: ["open", "in_review", "escalated"] } },
    orderBy: [{ severity: "desc" }, { createdAt: "asc" }],
    take: 100,
  });
  const posts = await prisma.forumPost.findMany({
    where: { id: { in: hiddenMeta.map((m) => m.postId) } },
    select: { id: true, body: true, authorId: true },
  });
  const names = await namesOf(posts.map((p) => p.authorId));
  return {
    hidden: hiddenMeta.map((m) => ({
      postId: m.postId,
      reason: m.hiddenReason,
      author: names.get(posts.find((p) => p.id === m.postId)?.authorId ?? "") ?? "A member",
      excerpt: (posts.find((p) => p.id === m.postId)?.body ?? "").slice(0, 120),
    })),
    openReports: reports.map((r) => ({
      id: r.id,
      category: r.category,
      severity: r.severity,
      status: r.status,
      subjectId: r.subjectId,
      createdAt: r.createdAt,
    })),
  };
}
export async function log(actor: Actor, courseId: string) {
  await mustTeachCourse(actor, courseId);
  const forums = await prisma.forum.findMany({ where: { courseId }, select: { id: true } });
  return prisma.forumModerationAction.findMany({
    where: { forumId: { in: forums.map((f) => f.id) } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
