// A36 IAM022 — see and end your own sessions, or all but this one. Each token carries its session id; the guard refuses a token whose session was ended (checked from a short-lived cache that is cleared the moment a session is revoked). Administrators can end every session of a person who has lost a device.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { revokeProblem, sessionLive } from "./a36-iam-rules.js";
import { dropSid } from "./iam-signin-core.js";
import { enqueue as enqueueLogout } from "./logout-fanout-service.js"; // A37 IAM029
export async function mySessions(userId: string, currentSid: string | null, now = new Date()) {
  const rows = await prisma.userSession.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: now } },
    orderBy: { lastSeenAt: "desc" },
    take: 50,
  });
  return rows.map((s) => ({
    id: s.id,
    device: s.deviceLabel,
    ip: s.ip ? s.ip.replace(/\.\d+$/, ".*") : null,
    signedInAt: s.createdAt,
    lastSeenAt: s.lastSeenAt,
    current: s.id === currentSid,
  }));
}
export async function endSession(userId: string, sessionId: string, now = new Date()) {
  const s = await prisma.userSession.findUnique({ where: { id: sessionId } });
  const bad = revokeProblem(s, userId);
  if (bad) return fail(404, bad);
  await prisma.userSession.update({
    where: { id: sessionId },
    data: { revokedAt: now, revokedReason: "user" },
  });
  dropSid(sessionId);
  void enqueueLogout(userId, sessionId, now);
  await audit(userId, "SESSION_ENDED", "UserSession", sessionId);
  return { ended: true };
}
export async function endOthers(userId: string, currentSid: string | null, now = new Date()) {
  const live = await prisma.userSession.findMany({
    where: {
      userId,
      revokedAt: null,
      expiresAt: { gt: now },
      ...(currentSid ? { id: { not: currentSid } } : {}),
    },
    select: { id: true },
  });
  if (live.length)
    await prisma.userSession.updateMany({
      where: { id: { in: live.map((s) => s.id) } },
      data: { revokedAt: now, revokedReason: "user_all_others" },
    });
  live.forEach((s) => dropSid(s.id));
  await audit(userId, "SESSIONS_ENDED_OTHERS", "User", userId, { count: live.length });
  return { ended: live.length };
}
export async function adminEndAll(
  actor: { id: string; role: string },
  targetId: string,
  now = new Date(),
) {
  if (!["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role))
    return fail(403, "Only the ICT office can end someone's sessions.");
  const t = await prisma.user.findUnique({ where: { id: targetId }, select: { id: true } });
  if (!t) return fail(404, "Account not found.");
  const live = await prisma.userSession.findMany({
    where: { userId: targetId, revokedAt: null },
    select: { id: true },
  });
  await prisma.userSession.updateMany({
    where: { userId: targetId, revokedAt: null },
    data: { revokedAt: now, revokedReason: "admin" },
  });
  live.forEach((s) => dropSid(s.id));
  void enqueueLogout(targetId, null, now);
  await prisma.user.update({ where: { id: targetId }, data: { sessionsValidFrom: now } });
  await audit(actor.id, "SESSIONS_ENDED_BY_ADMIN", "User", targetId, { count: live.length });
  await notify(
    targetId,
    "You were signed out",
    "An administrator ended your sessions. Sign in again; if this was unexpected change your password.",
  );
  return { ended: live.length };
}
/** Used by the session guard: is this token's session still alive? Touches lastSeenAt at most once a minute. */
export async function sessionAlive(sid: string, now = new Date()): Promise<boolean> {
  const s = await prisma.userSession.findUnique({
    where: { id: sid },
    select: { revokedAt: true, expiresAt: true, lastSeenAt: true },
  });
  if (!s || !sessionLive(s, now)) return false;
  if (now.getTime() - s.lastSeenAt.getTime() > 60_000)
    prisma.userSession
      .update({ where: { id: sid }, data: { lastSeenAt: now } })
      .catch(() => undefined);
  return true;
}
