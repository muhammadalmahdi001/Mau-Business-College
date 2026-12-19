// A44 MOB027 — offline content expiry: downloaded packs carry per-type lifetimes (quizzes 3 days, assignments 7, lessons 30); the phone asks which items are valid, expiring or expired, and a sweep removes packs for ended enrolments or very old downloads.
import { prisma } from "./prisma.js";
import { packExpiry, mayOpenOffline, expiryOf, EXPIRY_DAYS } from "./a44-mob-rules.js";
import { fail, audit, asArray, asObj, type Actor } from "./a44-kit.js";
import { canAccessCourseContent } from "./course-access.js";

export const policy = () => ({
  days: EXPIRY_DAYS,
  warnHours: 48,
  note: "Expired items stay on the phone but cannot be opened offline until you go online and refresh.",
});
export async function status(actor: Actor, courseId: string, deviceId: string, now = new Date()) {
  const pack = await prisma.a43OfflinePack.findUnique({
    where: { userId_deviceId_courseId: { userId: actor.id, deviceId, courseId } },
  });
  if (!pack) return fail(404, "No offline pack for this course on this device.");
  const items = asArray<{ id: string; kind: string }>(asObj(pack.manifest).items);
  const ex = packExpiry(items, pack.createdAt, now);
  return {
    courseId,
    deviceId,
    downloadedAt: pack.createdAt,
    ...ex,
    mustRefresh: ex.expired.length > 0,
  };
}
export async function mayOpen(
  actor: Actor,
  courseId: string,
  deviceId: string,
  itemKind: string,
  online: boolean,
) {
  const pack = await prisma.a43OfflinePack.findUnique({
    where: { userId_deviceId_courseId: { userId: actor.id, deviceId, courseId } },
  });
  if (!pack)
    return {
      allowed: online,
      reason: online ? "Not downloaded; streaming online." : "Not downloaded.",
    };
  const e = expiryOf(itemKind, pack.createdAt);
  const ok = mayOpenOffline(e.state, online);
  return {
    allowed: ok,
    state: e.state,
    hoursLeft: e.hoursLeft,
    reason: ok ? "OK" : "This download has expired. Connect to refresh it.",
  };
}
export async function expiring(actor: Actor, withinHours = 48, now = new Date()) {
  const packs = await prisma.a43OfflinePack.findMany({ where: { userId: actor.id }, take: 100 });
  return packs
    .map((p) => {
      const ex = packExpiry(
        asArray<{ id: string; kind: string }>(asObj(p.manifest).items),
        p.createdAt,
        now,
      );
      return {
        courseId: p.courseId,
        deviceId: p.deviceId,
        nextExpiry: ex.nextExpiry,
        expiredItems: ex.expired.length,
        soonItems: ex.soon.length,
      };
    })
    .filter(
      (x) =>
        x.expiredItems ||
        (x.nextExpiry && x.nextExpiry.getTime() - now.getTime() <= withinHours * 3_600_000),
    );
}
/** Scheduled job: deletes packs older than 45 days or for courses the learner can no longer open. */
export async function sweep(now = new Date()) {
  const old = new Date(now.getTime() - 45 * 86_400_000);
  const packs = await prisma.a43OfflinePack.findMany({ take: 2000 });
  let removed = 0;
  for (const p of packs) {
    const stale = p.createdAt < old;
    const gone =
      !stale &&
      !(await canAccessCourseContent({ id: p.userId, role: "STUDENT" } as never, p.courseId).catch(
        () => false,
      ));
    if (stale || gone) {
      await prisma.a43OfflinePack.delete({ where: { id: p.id } });
      removed++;
    }
  }
  if (removed)
    await audit(null, "mob.offline.expiry_sweep", "A43OfflinePack", "sweep", { removed });
  return { checked: packs.length, removed };
}
