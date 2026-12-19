// A44 COL032 — discussion retention policies: each topic can expire after a quiet period and then be archived, anonymised or deleted; a preview shows what the next run would do and the sweep applies it.
import { prisma } from "./prisma.js";
import { retentionDue, retentionProblems } from "./a44-col-rules.js";
import { fail, audit, topicCtx, mustTeachCourse, type Actor } from "./a44-kit.js";

export async function set(actor: Actor, topicId: string, days: number | null, action: string) {
  const t = await topicCtx(topicId);
  await mustTeachCourse(actor, t.courseId);
  const p = retentionProblems(days, action);
  if (p.length) fail(400, p[0]);
  await prisma.a44Topic.update({
    where: { id: topicId },
    data: { retentionDays: days, retentionAction: action },
  });
  await audit(actor.id, "col.retention.set", "A44Topic", topicId, { days, action });
  return { topicId, retentionDays: days, action };
}
async function lastPost(topicId: string) {
  const metas = await prisma.a44PostMeta.findMany({
    where: { topicId },
    select: { postId: true },
    take: 5000,
  });
  const last = await prisma.forumPost.findFirst({
    where: { id: { in: metas.map((m) => m.postId) } },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  return last?.createdAt ?? null;
}
export async function preview(actor: Actor, courseId: string, now = new Date()) {
  await mustTeachCourse(actor, courseId);
  const ts = await prisma.a44Topic.findMany({
    where: { courseId, retentionDays: { not: null }, archivedAt: null },
    take: 200,
  });
  const out = [];
  for (const t of ts)
    out.push({
      topicId: t.id,
      title: t.title,
      ...retentionDue(
        {
          retentionDays: t.retentionDays,
          retentionAction: t.retentionAction,
          lastPostAt: await lastPost(t.id),
          createdAt: t.createdAt,
          archivedAt: t.archivedAt,
        },
        now,
      ),
    });
  return out;
}
export async function applyTo(topicId: string, action: string, actorId: string | null) {
  const metas = await prisma.a44PostMeta.findMany({
    where: { topicId },
    select: { postId: true },
    take: 10_000,
  });
  const ids = metas.map((m) => m.postId);
  if (action === "archive")
    await prisma.a44Topic.update({
      where: { id: topicId },
      data: { archivedAt: new Date(), locked: true },
    });
  if (action === "anonymise") {
    await prisma.a44PostMeta.updateMany({
      where: { topicId },
      data: { anonymous: true, alias: "Former participant" },
    });
    await prisma.a44Topic.update({
      where: { id: topicId },
      data: { archivedAt: new Date(), locked: true },
    });
  }
  if (action === "delete") {
    await prisma.a44PostAttachment.deleteMany({ where: { postId: { in: ids } } });
    await prisma.a44PostRevision.deleteMany({ where: { postId: { in: ids } } });
    await prisma.forumPost.deleteMany({ where: { id: { in: ids } } });
    await prisma.a44PostMeta.deleteMany({ where: { topicId } });
    await prisma.a44Topic.update({
      where: { id: topicId },
      data: { archivedAt: new Date(), locked: true },
    });
  }
  await audit(actorId, `col.retention.${action}`, "A44Topic", topicId, { posts: ids.length });
  return ids.length;
}
/** Scheduled job: applies every due retention rule. */
export async function sweep(now = new Date()) {
  const ts = await prisma.a44Topic.findMany({
    where: { retentionDays: { not: null }, archivedAt: null },
    take: 500,
  });
  let done = 0,
    posts = 0;
  for (const t of ts) {
    const d = retentionDue(
      {
        retentionDays: t.retentionDays,
        retentionAction: t.retentionAction,
        lastPostAt: await lastPost(t.id),
        createdAt: t.createdAt,
        archivedAt: null,
      },
      now,
    );
    if (d.due) {
      posts += await applyTo(t.id, d.action, null);
      done++;
    }
  }
  return { checked: ts.length, applied: done, posts };
}
