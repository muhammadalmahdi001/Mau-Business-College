// A44 COL014 — anonymous posting: peers see a stable animal alias, trainers and senior staff can unmask a post with a recorded reason, and the topic decides whether anonymity is off, optional or required.
import { prisma } from "./prisma.js";
import { aliasFor, mayPostAnonymously, mayUnmask, ANON_MODES } from "./a44-col-rules.js";
import {
  fail,
  audit,
  notify,
  topicCtx,
  mustTeachCourse,
  teachesCourse,
  namesOf,
  type Actor,
  type TopicCtx,
} from "./a44-kit.js";

const secret = () => process.env.ANON_ALIAS_SECRET ?? process.env.JWT_SECRET ?? "dev-anon-secret";
export async function decide(
  t: TopicCtx,
  userId: string,
  wants: boolean,
): Promise<{ anonymous: boolean; alias: string | null }> {
  const r = mayPostAnonymously(t.anonymousMode, wants);
  if (!r.ok) fail(400, r.reason ?? "Anonymous posts are not allowed.");
  return { anonymous: r.anonymous, alias: r.anonymous ? aliasFor(userId, t.id, secret()) : null };
}
export async function setMode(actor: Actor, topicId: string, mode: string) {
  if (!(ANON_MODES as readonly string[]).includes(mode))
    fail(400, "Choose off, optional or required.");
  const t = await topicCtx(topicId);
  await mustTeachCourse(actor, t.courseId);
  await prisma.a44Topic.update({ where: { id: topicId }, data: { anonymousMode: mode } });
  await audit(actor.id, "col.topic.anon_mode", "A44Topic", topicId, { mode });
  return { topicId, mode };
}
/** Unmasking is for people who handle conduct cases; the author is told that it happened. */
export async function unmask(actor: Actor, postId: string, reason: string) {
  if (reason.trim().length < 10) fail(400, "Give a reason of at least 10 characters.");
  const m = await prisma.a44PostMeta.findUnique({ where: { postId } });
  if (!m?.anonymous || !m.topicId) return fail(404, "That post is not anonymous.");
  const t = await topicCtx(m.topicId);
  if (
    !(
      mayUnmask(actor.role) ||
      (actor.role === "TRAINER" && (await teachesCourse(actor, t.courseId)))
    )
  )
    fail(403, "You can't unmask posts.");
  const p = await prisma.forumPost.findUnique({ where: { id: postId } });
  if (!p) return fail(404, "Post not found.");
  const name = (await namesOf([p.authorId])).get(p.authorId) ?? "Unknown";
  await audit(actor.id, "col.post.unmask", "ForumPost", postId, { reason, topicId: t.id });
  await notify(
    p.authorId,
    "Your anonymous post was unmasked",
    `A moderator viewed your identity on an anonymous post in "${t.title}". Reason: ${reason.slice(0, 200)}`,
  );
  return { postId, authorId: p.authorId, name, alias: m.alias };
}
export async function myAlias(actor: Actor, topicId: string) {
  const t = await topicCtx(topicId);
  return {
    topicId,
    mode: t.anonymousMode,
    alias: t.anonymousMode === "off" ? null : aliasFor(actor.id, t.id, secret()),
  };
}
export async function unmaskLog(actor: Actor, topicId: string) {
  const t = await topicCtx(topicId);
  await mustTeachCourse(actor, t.courseId);
  const metas = await prisma.a44PostMeta.findMany({
    where: { topicId, anonymous: true },
    select: { postId: true },
    take: 2000,
  });
  return prisma.auditLog.findMany({
    where: { action: "col.post.unmask", entityId: { in: metas.map((m) => m.postId) } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}
