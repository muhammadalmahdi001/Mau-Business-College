// A33 ENR016 — time-boxed guest/preview access to a course for someone who is not enrolled. decideCourseAccess consults this for non-enrolled users.
import { prisma } from "./prisma.js";
import { tempAccessActive, tempAccessProblem } from "./a33-registry-rules.js";
import { audit, fail, notify } from "./a33-kit.js";

export async function grantTemporaryAccess(
  input: { userId: string; courseId: string; kind: string; startsAt: Date; endsAt: Date },
  actorId: string,
) {
  const bad = tempAccessProblem(
    { kind: input.kind, startsAt: input.startsAt, endsAt: input.endsAt },
    new Date(),
  );
  if (bad) fail(400, bad);
  const [u, c] = await Promise.all([
    prisma.user.findUnique({ where: { id: input.userId }, select: { id: true } }),
    prisma.course.findUnique({ where: { id: input.courseId }, select: { id: true, title: true } }),
  ]);
  if (!u || !c) fail(404, !u ? "User not found." : "Course not found.");
  const overlap = await prisma.temporaryLearningAccess.findFirst({
    where: {
      userId: input.userId,
      courseId: input.courseId,
      revokedAt: null,
      endsAt: { gt: input.startsAt },
      startsAt: { lt: input.endsAt },
    },
    select: { id: true },
  });
  if (overlap) fail(409, "This person already has temporary access for part of that period.");
  const row = await prisma.temporaryLearningAccess.create({
    data: {
      userId: input.userId,
      courseId: input.courseId,
      kind: input.kind,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      grantedById: actorId,
    },
  });
  await notify(
    input.userId,
    "Temporary course access",
    `You can view ${c!.title} until ${input.endsAt.toISOString().slice(0, 10)}.`,
  );
  await audit(actorId, "TEMP_ACCESS_GRANTED", "TemporaryLearningAccess", row.id);
  return row;
}
export async function revokeTemporaryAccess(id: string, actorId: string) {
  const r = await prisma.temporaryLearningAccess.findUnique({ where: { id } });
  if (!r) return fail(404, "Not found.");
  if (r.revokedAt) fail(409, "Already revoked.");
  await audit(actorId, "TEMP_ACCESS_REVOKED", "TemporaryLearningAccess", id);
  return prisma.temporaryLearningAccess.update({ where: { id }, data: { revokedAt: new Date() } });
}
/** Used by decideCourseAccess: an active grant for this user and course, or null. */
export async function activeTemporaryAccess(userId: string, courseId: string) {
  const now = new Date();
  const rows = await prisma.temporaryLearningAccess.findMany({
    where: { userId, courseId, revokedAt: null, endsAt: { gt: now } },
    take: 5,
  });
  return rows.find((r) => tempAccessActive(r, now)) ?? null;
}
export const listTemporaryAccess = (f: {
  courseId?: string;
  userId?: string;
  activeOnly?: boolean;
}) =>
  prisma.temporaryLearningAccess.findMany({
    where: {
      ...(f.courseId ? { courseId: f.courseId } : {}),
      ...(f.userId ? { userId: f.userId } : {}),
      ...(f.activeOnly ? { revokedAt: null, endsAt: { gt: new Date() } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
