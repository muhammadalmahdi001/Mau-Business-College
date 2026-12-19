// A43 CNT060 — content change notifications: learners can follow a lesson; when the lesson text changes materially the followers get an in-app note saying how big the change is and what was added.
import { prisma } from "./prisma.js";
import { changeDigest, fnv } from "./a43-cnt-rules.js";
import { mustSeeLesson, mustTeachLesson, notify, type Actor } from "./a43-kit.js";
export async function follow(actor: Actor, lessonId: string, on: boolean) {
  await mustSeeLesson(actor, lessonId);
  if (on)
    await prisma.a43ChangeSubscription.upsert({
      where: { lessonId_userId: { lessonId, userId: actor.id } },
      create: { lessonId, userId: actor.id },
      update: {},
    });
  else await prisma.a43ChangeSubscription.deleteMany({ where: { lessonId, userId: actor.id } });
  return { lessonId, following: on };
}
export async function following(actor: Actor, lessonId: string) {
  await mustSeeLesson(actor, lessonId);
  return {
    following: !!(await prisma.a43ChangeSubscription.findUnique({
      where: { lessonId_userId: { lessonId, userId: actor.id } },
    })),
  };
}
/** Called after a lesson is saved, or by the trainer ("tell followers"). Minor edits (typos) are skipped unless forced. */
export async function announce(
  actor: Actor,
  lessonId: string,
  previousBody: string,
  opts: { force?: boolean; note?: string } = {},
) {
  const l = await mustTeachLesson(actor, lessonId);
  const now =
    (await prisma.lesson.findUnique({ where: { id: lessonId }, select: { contentBody: true } }))
      ?.contentBody ?? "";
  if (fnv(previousBody) === fnv(now)) return { sent: 0, level: "none" };
  const d = changeDigest(previousBody, now);
  if (d.level === "minor" && !opts.force)
    return { sent: 0, level: d.level, skipped: "Minor edit — followers not told." };
  const subs = await prisma.a43ChangeSubscription.findMany({ where: { lessonId }, take: 5000 });
  const fresh = subs.filter(
    (s) => !s.lastNotifiedAt || Date.now() - s.lastNotifiedAt.getTime() > 3_600_000 || opts.force,
  );
  let sent = 0;
  for (const s of fresh) {
    await notify(
      s.userId,
      `Updated: ${l.title}`.slice(0, 120),
      `${d.level} change (${d.added} added, ${d.removed} removed). ${opts.note ?? d.preview}`.slice(
        0,
        400,
      ),
    );
    await prisma.a43ChangeSubscription.update({
      where: { id: s.id },
      data: { lastNotifiedAt: new Date() },
    });
    sent++;
  }
  return { sent, level: d.level, added: d.added, removed: d.removed };
}
