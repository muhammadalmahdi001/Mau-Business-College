// A43 CNT034 — collaborative content editing: co-authors take a soft lock with a heartbeat; saving merges their edits with anything saved since (three-way, conflicts marked) instead of overwriting.
import { prisma } from "./prisma.js";
import { threeWayMerge, fnv, sanitizeHtml } from "./a43-cnt-rules.js";
import { mustTeachLesson, fail, type Actor } from "./a43-kit.js";
const STALE_MS = 90_000;
export async function open(actor: Actor, lessonId: string) {
  await mustTeachLesson(actor, lessonId);
  const l = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: { contentBody: true },
  });
  const body = l?.contentBody ?? "";
  await prisma.a43EditLock.upsert({
    where: { lessonId_userId: { lessonId, userId: actor.id } },
    create: { lessonId, userId: actor.id, baseHash: fnv(body), baseBody: body },
    update: { baseHash: fnv(body), baseBody: body, heartbeatAt: new Date(), startedAt: new Date() },
  });
  return { lessonId, body, baseHash: fnv(body), others: await others(actor, lessonId) };
}
export async function others(actor: Actor, lessonId: string) {
  const since = new Date(Date.now() - STALE_MS);
  const rows = await prisma.a43EditLock.findMany({
    where: { lessonId, heartbeatAt: { gt: since }, userId: { not: actor.id } },
  });
  const users = await prisma.user.findMany({
    where: { id: { in: rows.map((r) => r.userId) } },
    select: { id: true, email: true },
  });
  return rows.map((r) => ({
    userId: r.userId,
    who: users.find((u) => u.id === r.userId)?.email ?? r.userId,
    since: r.startedAt,
    lastSeen: r.heartbeatAt,
  }));
}
export async function heartbeat(actor: Actor, lessonId: string) {
  await prisma.a43EditLock.updateMany({
    where: { lessonId, userId: actor.id },
    data: { heartbeatAt: new Date() },
  });
  return { others: await others(actor, lessonId) };
}
export async function save(actor: Actor, lessonId: string, mine: string) {
  await mustTeachLesson(actor, lessonId);
  const lock = await prisma.a43EditLock.findUnique({
    where: { lessonId_userId: { lessonId, userId: actor.id } },
  });
  if (!lock) return fail(409, "Open the lesson for editing first.");
  const cur =
    (await prisma.lesson.findUnique({ where: { id: lessonId }, select: { contentBody: true } }))
      ?.contentBody ?? "";
  const safe = sanitizeHtml(mine).html;
  const merged =
    fnv(cur) === lock.baseHash
      ? { text: safe, conflicts: 0, clean: true }
      : threeWayMerge(lock.baseBody, safe, cur);
  if (!merged.clean)
    return {
      saved: false,
      conflicts: merged.conflicts,
      merged: merged.text,
      message:
        "Someone saved changes to the same lines. Review the marked conflicts, then save again.",
    };
  await prisma.$transaction([
    prisma.lessonVersion.create({
      data: { lessonId, contentBody: cur, editedById: actor.id, wasApproved: true },
    }),
    prisma.lesson.update({ where: { id: lessonId }, data: { contentBody: merged.text } }),
    prisma.a43EditLock.update({
      where: { id: lock.id },
      data: { baseHash: fnv(merged.text), baseBody: merged.text, heartbeatAt: new Date() },
    }),
  ]);
  return { saved: true, merged: fnv(cur) !== lock.baseHash, conflicts: 0, body: merged.text };
}
export async function close(actor: Actor, lessonId: string) {
  await prisma.a43EditLock.deleteMany({ where: { lessonId, userId: actor.id } });
  return { closed: true };
}
export async function sweepStale(now = new Date()) {
  const r = await prisma.a43EditLock.deleteMany({
    where: { heartbeatAt: { lt: new Date(now.getTime() - 24 * 3600_000) } },
  });
  return r.count;
}
