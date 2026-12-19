// A31 LIVE004/011/012/018/019/025/039 — live-session operations service.
import { prisma } from "./prisma.js";
import * as R from "./live-session-ops-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};
type Actor = { id: string; role: string };

async function session(id: string) {
  const s = await prisma.liveClassSession.findUnique({
    where: { id },
    select: {
      id: true,
      courseId: true,
      title: true,
      hostUserId: true,
      status: true,
      recordingUrl: true,
      scheduledAt: true,
      durationMinutes: true,
    },
  });
  if (!s) fail(404, "Live class not found.");
  return s!;
}
export const cohostIds = async (sessionId: string) =>
  (await prisma.liveSessionCohost.findMany({ where: { sessionId }, select: { userId: true } })).map(
    (c) => c.userId,
  );
export async function isBarred(sessionId: string, userId: string) {
  return !!(await prisma.liveSessionBar.findUnique({
    where: { sessionId_userId: { sessionId, userId } },
    select: { id: true },
  }));
}
/** Host (or super admin) only. */
function assertHost(s: { hostUserId: string }, a: Actor) {
  if (s.hostUserId !== a.id && a.role !== "SUPER_ADMIN") fail(403, "Only the host can do that.");
}

export async function addCohost(a: Actor, sessionId: string, userId: string) {
  const s = await session(sessionId);
  assertHost(s, a);
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  const bad = R.cohostProblem(s.hostUserId, userId, u?.role ?? null, await cohostIds(sessionId));
  if (bad) fail(409, bad);
  return prisma.liveSessionCohost.create({ data: { sessionId, userId, addedById: a.id } });
}
export async function removeCohost(a: Actor, sessionId: string, userId: string) {
  assertHost(await session(sessionId), a);
  await prisma.liveSessionCohost.deleteMany({ where: { sessionId, userId } });
  return { ok: true };
}
export async function listCohosts(sessionId: string) {
  const ids = await cohostIds(sessionId);
  return prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true } });
}

export async function setHand(a: Actor, sessionId: string, raising: boolean) {
  const s = await session(sessionId);
  const joined = !!(await prisma.liveClassAttendee.findUnique({
    where: { sessionId_userId: { sessionId, userId: a.id } },
    select: { id: true },
  }));
  const open = await prisma.liveHandRaise.findFirst({
    where: { sessionId, userId: a.id, loweredAt: null },
  });
  const bad = R.handProblem(s.status, !!open, raising, joined);
  if (bad) fail(409, bad);
  if (raising) await prisma.liveHandRaise.create({ data: { sessionId, userId: a.id } });
  else
    await prisma.liveHandRaise.update({
      where: { id: open!.id },
      data: { loweredAt: new Date(), loweredById: a.id },
    });
  return { ok: true, raised: raising };
}
export async function lowerHand(a: Actor, sessionId: string, userId: string) {
  const s = await session(sessionId);
  if (
    s.hostUserId !== a.id &&
    a.role !== "SUPER_ADMIN" &&
    !(await cohostIds(sessionId)).includes(a.id)
  )
    fail(403, "Only the host or a co-host can do that.");
  await prisma.liveHandRaise.updateMany({
    where: { sessionId, userId, loweredAt: null },
    data: { loweredAt: new Date(), loweredById: a.id },
  });
  return { ok: true };
}
export async function queue(a: Actor, sessionId: string) {
  const s = await session(sessionId);
  const staff =
    s.hostUserId === a.id ||
    a.role === "SUPER_ADMIN" ||
    (await cohostIds(sessionId)).includes(a.id);
  const rows = await prisma.liveHandRaise.findMany({
    where: { sessionId, loweredAt: null },
    take: 200,
  });
  const q = R.handQueue(rows);
  if (!staff) return { mine: q.find((x) => x.userId === a.id)?.position ?? null, count: q.length };
  const users = await prisma.student.findMany({
    where: { userId: { in: q.map((x) => x.userId) } },
    select: { userId: true, fullName: true },
  });
  const m = new Map(users.map((u) => [u.userId, u.fullName]));
  return {
    count: q.length,
    queue: q.map((x) => ({ ...x, name: m.get(x.userId) ?? "Participant" })),
  };
}

export async function removeParticipant(
  a: Actor,
  sessionId: string,
  userId: string,
  reason: string,
) {
  const s = await session(sessionId);
  if (
    s.hostUserId !== a.id &&
    a.role !== "SUPER_ADMIN" &&
    !(await cohostIds(sessionId)).includes(a.id)
  )
    fail(403, "Only the host or a co-host can do that.");
  const att = await prisma.liveClassAttendee.findUnique({
    where: { sessionId_userId: { sessionId, userId } },
  });
  const role = (await cohostIds(sessionId)).includes(userId) ? "cohost" : (att?.role ?? "attendee");
  const bad = R.removeProblem(
    { userId, role },
    a.id,
    s.hostUserId,
    reason,
    await isBarred(sessionId, userId),
  );
  if (bad) fail(409, bad);
  await prisma.$transaction([
    prisma.liveSessionBar.create({
      data: { sessionId, userId, reason: reason.trim(), removedById: a.id },
    }),
    prisma.liveHandRaise.updateMany({
      where: { sessionId, userId, loweredAt: null },
      data: { loweredAt: new Date(), loweredById: a.id },
    }),
    prisma.auditLog.create({
      data: {
        userId: a.id,
        action: "LIVE_PARTICIPANT_REMOVED",
        entityType: "LiveClassSession",
        entityId: sessionId,
      },
    }),
  ]);
  return { ok: true };
}
export async function reinstate(a: Actor, sessionId: string, userId: string) {
  const s = await session(sessionId);
  if (s.hostUserId !== a.id && a.role !== "SUPER_ADMIN")
    fail(403, "Only the host can reinstate someone.");
  await prisma.liveSessionBar.deleteMany({ where: { sessionId, userId } });
  return { ok: true };
}

export async function publishRecording(
  a: Actor,
  sessionId: string,
  input: { access: string; expiresAt?: Date | null },
) {
  const s = await session(sessionId);
  assertHost(s, a);
  const bad = R.recordingPolicyProblem(input, s.status, !!s.recordingUrl, new Date());
  if (bad) fail(409, bad);
  const row = await prisma.liveRecordingPolicy.upsert({
    where: { sessionId },
    create: {
      sessionId,
      access: input.access,
      publishedAt: new Date(),
      expiresAt: input.expiresAt ?? null,
      publishedById: a.id,
    },
    update: {
      access: input.access,
      publishedAt: new Date(),
      unpublishedAt: null,
      expiresAt: input.expiresAt ?? null,
      publishedById: a.id,
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: a.id,
      action: "LIVE_RECORDING_PUBLISHED",
      entityType: "LiveClassSession",
      entityId: sessionId,
    },
  });
  return row;
}
export async function unpublishRecording(a: Actor, sessionId: string) {
  assertHost(await session(sessionId), a);
  await prisma.liveRecordingPolicy.updateMany({
    where: { sessionId },
    data: { unpublishedAt: new Date() },
  });
  await prisma.auditLog.create({
    data: {
      userId: a.id,
      action: "LIVE_RECORDING_UNPUBLISHED",
      entityType: "LiveClassSession",
      entityId: sessionId,
    },
  });
  return { ok: true };
}
export const recordingPolicyFor = (sessionId: string) =>
  prisma.liveRecordingPolicy.findUnique({ where: { sessionId } });
/** Used by the course session list: one query for all sessions, then the pure visibility rule. */
export async function visibleRecordings(
  sessionIds: string[],
  isStaff: boolean,
): Promise<Set<string>> {
  if (isStaff) return new Set(sessionIds);
  const rows = await prisma.liveRecordingPolicy.findMany({
    where: { sessionId: { in: sessionIds } },
  });
  const now = new Date();
  return new Set(rows.filter((r) => R.recordingVisible(r, false, now)).map((r) => r.sessionId));
}

/** Called by the PATCH route: refuses a double-booked host and records the change. */
export async function checkAndLogReschedule(
  s: { id: string; hostUserId: string; scheduledAt: Date; durationMinutes: number },
  next: { scheduledAt: Date; durationMinutes: number },
  changedById: string,
  reason?: string | null,
) {
  const mine = await prisma.liveClassSession.findMany({
    where: {
      hostUserId: s.hostUserId,
      status: { in: ["SCHEDULED", "LIVE"] },
      scheduledAt: {
        gte: new Date(next.scheduledAt.getTime() - 12 * 3_600_000),
        lte: new Date(next.scheduledAt.getTime() + 12 * 3_600_000),
      },
    },
    select: { id: true, scheduledAt: true, durationMinutes: true, status: true, title: true },
  });
  const clash = R.clashingSession(mine, { id: s.id, ...next });
  if (clash) fail(409, `You are already hosting "${clash.title}" at that time.`);
  const e = R.changeEntry(s, next, reason);
  if (e) await prisma.liveSessionChange.create({ data: { sessionId: s.id, ...e, changedById } });
}
export const changeHistory = (sessionId: string) =>
  prisma.liveSessionChange.findMany({
    where: { sessionId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

export async function linkLesson(a: Actor, sessionId: string, lessonId: string) {
  const s = await session(sessionId);
  assertHost(s, a);
  const l = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: { module: { select: { courseId: true } } },
  });
  const dup = !!(await prisma.liveSessionLesson.findUnique({
    where: { sessionId_lessonId: { sessionId, lessonId } },
    select: { id: true },
  }));
  const bad = R.lessonLinkProblem(s.courseId, l?.module.courseId ?? null, dup);
  if (bad) fail(409, bad);
  return prisma.liveSessionLesson.create({ data: { sessionId, lessonId, linkedById: a.id } });
}
export async function unlinkLesson(a: Actor, sessionId: string, lessonId: string) {
  assertHost(await session(sessionId), a);
  await prisma.liveSessionLesson.deleteMany({ where: { sessionId, lessonId } });
  return { ok: true };
}
export async function sessionsForLesson(lessonId: string) {
  const links = await prisma.liveSessionLesson.findMany({
    where: { lessonId },
    select: { sessionId: true },
  });
  const rows = await prisma.liveClassSession.findMany({
    where: { id: { in: links.map((l) => l.sessionId) }, status: { not: "CANCELLED" } },
    select: { id: true, title: true, scheduledAt: true, status: true },
    orderBy: { scheduledAt: "asc" },
  });
  return rows;
}
