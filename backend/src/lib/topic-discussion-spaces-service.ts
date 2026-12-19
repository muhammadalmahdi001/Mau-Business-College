// A44 COL002 — topic-specific discussion spaces: a trainer opens a topic inside the course forum; learners enter it (if allowed), read it and post, with every other COL rule applied on the way in.
import { prisma } from "./prisma.js";
import { topicProblems, tokens } from "./a44-col-rules.js";
import {
  fail,
  audit,
  j,
  topicCtx,
  mustTeachCourse,
  mustOpenCourse,
  teachesCourse,
  audienceOf,
  namesOf,
  type Actor,
} from "./a44-kit.js";
import * as access from "./restricted-discussion-access-service.js";
import * as anon from "./anonymous-posting-service.js";
import * as notices from "./discussion-notifications-service.js";
import * as guidelines from "./community-guidelines-acknowledgement-service.js";

export async function forumOf(courseId: string, actorId: string) {
  const f = await prisma.forum.findFirst({ where: { courseId }, orderBy: { createdAt: "asc" } });
  if (f) return f;
  return prisma.forum.create({ data: { courseId, title: "Course discussion" } });
}
export type TopicInput = {
  title: string;
  kind?: string;
  prompt?: string | null;
  pinned?: boolean;
  graded?: boolean;
  gradeMax?: number;
  dueAt?: Date | null;
  anonymousMode?: string;
  restrictedTo?: string[];
};
export async function createTopic(actor: Actor, courseId: string, input: TopicInput) {
  await mustTeachCourse(actor, courseId);
  const kind = input.kind ?? "topic";
  const problems = topicProblems({
    title: input.title,
    kind,
    prompt: input.prompt,
    dueAt: input.dueAt,
  });
  if (problems.length) fail(400, problems[0]);
  const forum = await forumOf(courseId, actor.id);
  const t = await prisma.a44Topic.create({
    data: {
      forumId: forum.id,
      courseId,
      title: input.title.trim(),
      prompt: input.prompt?.trim() ?? null,
      kind,
      createdById: actor.id,
      pinned: !!input.pinned,
      graded: !!input.graded,
      gradeMax: input.gradeMax ?? 100,
      dueAt: input.dueAt ?? null,
      anonymousMode: input.anonymousMode ?? "off",
      restrictedTo: j(input.restrictedTo ?? []),
      rubric: j([]),
    },
  });
  await prisma.a44TopicSubscription.upsert({
    where: { userId_topicId: { userId: actor.id, topicId: t.id } },
    update: {},
    create: { userId: actor.id, topicId: t.id, mode: "all" },
  });
  await audit(actor.id, "col.topic.create", "A44Topic", t.id, { courseId, kind });
  return t;
}
export async function listTopics(actor: Actor, courseId: string) {
  await mustOpenCourse(actor, courseId);
  const isStaff = await teachesCourse(actor, courseId);
  const who = await audienceOf(actor);
  const topics = await prisma.a44Topic.findMany({
    where: { courseId, ...(isStaff ? {} : { archivedAt: null }) },
    orderBy: [{ pinned: "desc" }, { createdAt: "desc" }],
    take: 200,
  });
  const metas = await prisma.a44PostMeta.groupBy({
    by: ["topicId"],
    where: { topicId: { in: topics.map((t) => t.id) }, hidden: false },
    _count: { _all: true },
  });
  const counts = new Map(metas.map((m) => [m.topicId, m._count._all]));
  const subs = await prisma.a44TopicSubscription.findMany({
    where: { userId: actor.id, topicId: { in: topics.map((t) => t.id) } },
  });
  const mode = new Map(subs.map((s) => [s.topicId, s.mode]));
  return topics
    .filter((t) => isStaff || access.decide(t.restrictedTo, who).ok)
    .map((t) => ({
      id: t.id,
      title: t.title,
      kind: t.kind,
      pinned: t.pinned,
      locked: t.locked,
      graded: t.graded,
      dueAt: t.dueAt,
      posts: counts.get(t.id) ?? 0,
      anonymousMode: t.anonymousMode,
      archived: !!t.archivedAt,
      subscription: mode.get(t.id) ?? "off",
      createdAt: t.createdAt,
    }));
}
export async function openTopic(actor: Actor, topicId: string, page = 1) {
  const t = await topicCtx(topicId);
  await mustOpenCourse(actor, t.courseId);
  const isStaff = await teachesCourse(actor, t.courseId);
  if (!isStaff) await access.mustEnter(actor, topicId);
  const size = 50;
  const metas = await prisma.a44PostMeta.findMany({ where: { topicId: t.id }, take: 2000 });
  const metaOf = new Map(metas.map((m) => [m.postId, m]));
  const posts = await prisma.forumPost.findMany({
    where: { id: { in: metas.map((m) => m.postId) } },
    orderBy: { createdAt: "asc" },
    skip: (Math.max(page, 1) - 1) * size,
    take: size,
  });
  const names = await namesOf(posts.map((p) => p.authorId));
  const rows = posts.map((p) => {
    const m = metaOf.get(p.id);
    const hidden = !!m?.hidden && !isStaff;
    return {
      id: p.id,
      parentId: p.parentId,
      author: m?.anonymous ? (m.alias ?? "Anonymous") : (names.get(p.authorId) ?? "A member"),
      mine: p.authorId === actor.id,
      body: hidden ? "[This post was hidden by a moderator.]" : p.body,
      hidden: !!m?.hidden,
      edited: (m?.editCount ?? 0) > 0,
      createdAt: p.createdAt,
    };
  });
  return {
    topic: {
      id: t.id,
      title: t.title,
      kind: t.kind,
      locked: t.locked,
      graded: t.graded,
      anonymousMode: t.anonymousMode,
      prompt:
        (await prisma.a44Topic.findUnique({ where: { id: t.id }, select: { prompt: true } }))
          ?.prompt ?? null,
    },
    page,
    posts: rows,
  };
}
export async function post(
  actor: Actor,
  topicId: string,
  input: { body: string; parentId?: string | null; anonymous?: boolean },
) {
  const t = await topicCtx(topicId);
  await mustOpenCourse(actor, t.courseId);
  const isStaff = await teachesCourse(actor, t.courseId);
  if (t.archivedAt) fail(423, "This topic is archived.");
  if (t.locked && !isStaff) fail(423, "This topic is locked.");
  if (!isStaff) {
    await access.mustEnter(actor, topicId);
    await guidelines.requireAcknowledged(actor, t.courseId);
  }
  const body = input.body.trim();
  if (!body) fail(400, "Write something before posting.");
  if (body.length > 10_000) fail(400, "Posts are limited to 10000 characters.");
  let parentAuthor: string | null = null;
  if (input.parentId) {
    const parent = await prisma.forumPost.findUnique({ where: { id: input.parentId } });
    const pm = parent
      ? await prisma.a44PostMeta.findUnique({ where: { postId: parent.id } })
      : null;
    if (!parent) return fail(404, "The post you are replying to was not found.");
    if (pm?.topicId !== t.id) return fail(400, "You can only reply to a post in the same topic.");
    parentAuthor = parent.authorId;
  }
  const a = await anon.decide(t, actor.id, !!input.anonymous);
  const created = await prisma.forumPost.create({
    data: { forumId: t.forumId, authorId: actor.id, body, parentId: input.parentId ?? null },
  });
  await prisma.a44PostMeta.create({
    data: {
      postId: created.id,
      topicId: t.id,
      anonymous: a.anonymous,
      alias: a.alias,
      searchText: tokens(body).slice(0, 400).join(" "),
    },
  });
  await notices.fanOut(t, created.id, actor.id, body, parentAuthor, a.alias);
  return {
    id: created.id,
    topicId: t.id,
    anonymous: a.anonymous,
    alias: a.alias,
    createdAt: created.createdAt,
  };
}
