// A44 COL012 — post editing history: authors can edit for 30 minutes, every earlier body is kept as a numbered revision, and anyone who can read the post can see what changed.
import { prisma } from "./prisma.js";
import { mayEditPost, lineDiff } from "./a44-col-rules.js";
import {
  fail,
  audit,
  topicCtx,
  mustOpenCourse,
  teachesCourse,
  namesOf,
  type Actor,
} from "./a44-kit.js";
import * as access from "./restricted-discussion-access-service.js";

async function load(postId: string) {
  const p = await prisma.forumPost.findUnique({ where: { id: postId } });
  const m = p ? await prisma.a44PostMeta.findUnique({ where: { postId } }) : null;
  if (!p || !m?.topicId) return fail(404, "Post not found.");
  return { p, m, t: await topicCtx(m.topicId) };
}
export async function edit(actor: Actor, postId: string, body: string, reason?: string) {
  const { p, m, t } = await load(postId);
  const ok = mayEditPost(
    { authorId: p.authorId, createdAt: p.createdAt, locked: t.locked },
    actor.id,
    actor.role,
  );
  if (!ok.ok) fail(403, ok.reason ?? "You can't edit this post.");
  const next = body.trim();
  if (!next || next.length > 10_000) fail(400, "A post must be 1 to 10000 characters.");
  if (next === p.body) fail(400, "Nothing changed.");
  const version = m.editCount + 1;
  await prisma.a44PostRevision.create({
    data: { postId, version, body: p.body, editorId: actor.id, reason: reason ?? null },
  });
  await prisma.forumPost.update({ where: { id: postId }, data: { body: next } });
  await prisma.a44PostMeta.update({
    where: { postId },
    data: { editCount: version, editedAt: new Date() },
  });
  await audit(actor.id, "col.post.edit", "ForumPost", postId, { version });
  return { postId, version, editedAt: new Date() };
}
export async function history(actor: Actor, postId: string) {
  const { p, m, t } = await load(postId);
  await mustOpenCourse(actor, t.courseId);
  const staff = await teachesCourse(actor, t.courseId);
  if (!staff) await access.mustEnter(actor, t.id);
  const revs = await prisma.a44PostRevision.findMany({
    where: { postId },
    orderBy: { version: "asc" },
  });
  const names = await namesOf(revs.map((r) => r.editorId));
  const chain = [
    ...revs.map((r) => ({
      version: r.version,
      body: r.body,
      editor: m.anonymous ? (m.alias ?? "Anonymous") : (names.get(r.editorId) ?? "A member"),
      reason: r.reason,
      at: r.createdAt,
    })),
    { version: revs.length + 1, body: p.body, editor: "current", reason: null, at: p.createdAt },
  ];
  return {
    postId,
    edits: revs.length,
    revisions: chain.map((c, i) => ({
      ...c,
      diff: i ? lineDiff(chain[i - 1].body, c.body) : null,
    })),
  };
}
