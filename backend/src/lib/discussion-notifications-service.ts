// A44 COL008 — discussion notifications: per-topic subscription modes (all, digest, mentions, off), instant alerts for replies and @mentions, and a daily digest run.
import { prisma } from "./prisma.js";
import { shouldNotify, mentionsOf, digestText, SUB_MODES } from "./a44-col-rules.js";
import {
  fail,
  notify,
  topicCtx,
  mustOpenCourse,
  namesOf,
  type Actor,
  type TopicCtx,
} from "./a44-kit.js";

export async function subscribe(actor: Actor, topicId: string, mode: string) {
  if (!(SUB_MODES as readonly string[]).includes(mode))
    fail(400, "Choose all, digest, mentions or off.");
  const t = await topicCtx(topicId);
  await mustOpenCourse(actor, t.courseId);
  return prisma.a44TopicSubscription.upsert({
    where: { userId_topicId: { userId: actor.id, topicId } },
    update: { mode },
    create: { userId: actor.id, topicId, mode },
  });
}
export async function mine(actor: Actor) {
  const subs = await prisma.a44TopicSubscription.findMany({
    where: { userId: actor.id },
    take: 200,
  });
  const ts = await prisma.a44Topic.findMany({
    where: { id: { in: subs.map((s) => s.topicId) } },
    select: { id: true, title: true, courseId: true },
  });
  const by = new Map(ts.map((t) => [t.id, t]));
  return subs
    .filter((s) => by.has(s.topicId))
    .map((s) => ({
      topicId: s.topicId,
      title: by.get(s.topicId)!.title,
      courseId: by.get(s.topicId)!.courseId,
      mode: s.mode,
    }));
}
async function handleIds(handles: string[]): Promise<string[]> {
  if (!handles.length) return [];
  const users = await prisma.user.findMany({
    where: {
      OR: handles.map((h) => ({ email: { startsWith: `${h}@`, mode: "insensitive" as const } })),
    },
    select: { id: true },
    take: 40,
  });
  return users.map((u) => u.id);
}
/** Called after every post: tells each subscriber what their mode says (now, digest later, or nothing). */
export async function fanOut(
  topic: TopicCtx,
  postId: string,
  authorId: string,
  body: string,
  parentAuthorId: string | null,
  alias: string | null,
) {
  const subs = await prisma.a44TopicSubscription.findMany({
    where: { topicId: topic.id },
    take: 2000,
  });
  const mentioned = new Set(await handleIds(mentionsOf(body)));
  const sent: string[] = [];
  const who = alias ?? [...(await namesOf([authorId])).values()][0] ?? "Someone";
  const ids = new Set(subs.map((s) => s.userId));
  for (const m of mentioned) ids.add(m);
  if (parentAuthorId) ids.add(parentAuthorId);
  const mode = new Map(subs.map((s) => [s.userId, s.mode]));
  for (const u of ids) {
    const d = shouldNotify(mode.get(u) ?? "mentions", {
      isMine: u === authorId,
      isReplyToMe: u === parentAuthorId,
      mentionsMe: mentioned.has(u),
    });
    if (d === "now") {
      await notify(
        u,
        `New post in ${topic.title}`,
        `${who}: ${body.replace(/\s+/g, " ").slice(0, 120)}`,
      );
      sent.push(u);
    }
  }
  return { notified: sent.length };
}
/** Daily job: one notification per digest subscriber covering posts since their last digest. */
export async function runDigests(now = new Date()) {
  const subs = await prisma.a44TopicSubscription.findMany({
    where: { mode: "digest" },
    take: 5000,
  });
  let sent = 0;
  for (const s of subs) {
    const since = s.lastDigestAt ?? new Date(now.getTime() - 86_400_000);
    if (now.getTime() - since.getTime() < 20 * 3_600_000) continue;
    const t = await prisma.a44Topic.findUnique({ where: { id: s.topicId } });
    if (!t) continue;
    const metas = await prisma.a44PostMeta.findMany({
      where: { topicId: t.id, hidden: false },
      select: { postId: true, alias: true },
    });
    const posts = await prisma.forumPost.findMany({
      where: {
        id: { in: metas.map((m) => m.postId) },
        createdAt: { gt: since },
        authorId: { not: s.userId },
      },
      orderBy: { createdAt: "asc" },
      take: 200,
    });
    if (posts.length) {
      const al = new Map(metas.map((m) => [m.postId, m.alias]));
      const names = await namesOf(posts.map((p) => p.authorId));
      const d = digestText(
        t.title,
        posts.map((p) => ({
          alias: al.get(p.id) ?? names.get(p.authorId) ?? "A member",
          body: p.body,
          at: p.createdAt,
        })),
      );
      await notify(s.userId, d.title, d.body);
      sent++;
    }
    await prisma.a44TopicSubscription.update({ where: { id: s.id }, data: { lastDigestAt: now } });
  }
  return { sent };
}
