// A44 COL031 — community guidelines acknowledgement: learners must accept the current version before they can post; staff see who has not, and a new version asks everyone again.
import { prisma } from "./prisma.js";
import { acknowledgementStatus } from "./a44-col-rules.js";
import {
  fail,
  audit,
  notify,
  mustTeachCourse,
  teachesCourse,
  enrolledUserIds,
  namesOf,
  type Actor,
} from "./a44-kit.js";

export async function currentFor(courseId: string) {
  return (
    (await prisma.a44Guideline.findFirst({
      where: { courseId, active: true },
      orderBy: { version: "desc" },
    })) ??
    (await prisma.a44Guideline.findFirst({
      where: { courseId: null, active: true },
      orderBy: { version: "desc" },
    }))
  );
}
export async function status(actor: Actor, courseId: string) {
  const g = await currentFor(courseId);
  if (!g) return { required: false, status: "none" as const };
  const mine = await prisma.a44GuidelineAck.findMany({
    where: {
      userId: actor.id,
      guidelineId: {
        in: (
          await prisma.a44Guideline.findMany({
            where: { OR: [{ courseId }, { courseId: null }] },
            select: { id: true },
          })
        ).map((x) => x.id),
      },
    },
  });
  const vers = await prisma.a44Guideline.findMany({
    where: { id: { in: mine.map((m) => m.guidelineId) } },
    select: { version: true },
  });
  return {
    required: true,
    guidelineId: g.id,
    version: g.version,
    title: g.title,
    body: g.body,
    status: acknowledgementStatus(g.version, vers),
  };
}
export async function requireAcknowledged(actor: Actor, courseId: string) {
  const s = await status(actor, courseId);
  if (s.required && s.status !== "current")
    fail(409, "Please read and accept the community guidelines before posting.");
}
export async function acknowledge(actor: Actor, guidelineId: string) {
  const g = await prisma.a44Guideline.findUnique({ where: { id: guidelineId } });
  if (!g?.active) return fail(404, "Those guidelines are not current.");
  const a = await prisma.a44GuidelineAck.upsert({
    where: { guidelineId_userId: { guidelineId, userId: actor.id } },
    update: {},
    create: { guidelineId, userId: actor.id },
  });
  await audit(actor.id, "col.guideline.ack", "A44Guideline", guidelineId, { version: g.version });
  return { guidelineId, version: g.version, ackedAt: a.ackedAt };
}
export async function pending(actor: Actor, courseId: string) {
  await mustTeachCourse(actor, courseId);
  const g = await currentFor(courseId);
  if (!g) return { guideline: null, total: 0, missing: [] as { userId: string; name: string }[] };
  const users = await enrolledUserIds(courseId);
  const done = new Set(
    (
      await prisma.a44GuidelineAck.findMany({
        where: { guidelineId: g.id },
        select: { userId: true },
      })
    ).map((a) => a.userId),
  );
  const miss = users.filter((u) => !done.has(u));
  const names = await namesOf(miss.slice(0, 300));
  return {
    guideline: { id: g.id, version: g.version },
    total: users.length,
    accepted: users.length - miss.length,
    missing: miss.slice(0, 300).map((u) => ({ userId: u, name: names.get(u) ?? "Learner" })),
  };
}
export async function remind(actor: Actor, courseId: string) {
  const p = await pending(actor, courseId);
  for (const m of p.missing)
    await notify(
      m.userId,
      "Please accept the community guidelines",
      "You need to accept them before you can post in course discussions.",
    );
  return { reminded: p.missing.length };
}
export const isStaffFor = teachesCourse;
