// A43 LIVE020 — recording expiry policies: each session's recording can expire N days after publication; learners lose access then, staff keep it; a sweep unpublishes expired recordings and warns the host a week ahead.
import { prisma } from "./prisma.js";
import { recordingExpiresAt, securityProblems } from "./a43-live-rules.js";
import { mustHost, mustJoin, notify } from "./a43-live-support.js";
import { fail, type Actor } from "./a43-kit.js";
export async function setPolicy(actor: Actor, sessionId: string, days: number | null) {
  await mustHost(actor, sessionId);
  const pr = securityProblems({
    maxParticipants: 70,
    recordingExpiryDays: days,
    allowedEmailDomains: [],
  });
  if (pr.length) fail(400, pr.join(" "));
  await prisma.a43LiveSecurity.upsert({
    where: { sessionId },
    create: {
      sessionId,
      allowedEmailDomains: [],
      recordingExpiryDays: days,
      updatedById: actor.id,
    },
    update: { recordingExpiryDays: days, updatedById: actor.id, updatedAt: new Date() },
  });
  const pol = await prisma.liveRecordingPolicy.findUnique({ where: { sessionId } });
  if (pol?.publishedAt)
    await prisma.liveRecordingPolicy.update({
      where: { sessionId },
      data: { expiresAt: recordingExpiresAt(pol.publishedAt, days) },
    });
  return status(actor, sessionId);
}
export async function status(actor: Actor, sessionId: string, now = new Date()) {
  await mustJoin(actor, sessionId);
  const sec = await prisma.a43LiveSecurity.findUnique({ where: { sessionId } });
  const pol = await prisma.liveRecordingPolicy.findUnique({ where: { sessionId } });
  const exp = pol?.publishedAt
    ? recordingExpiresAt(pol.publishedAt, sec?.recordingExpiryDays ?? null)
    : null;
  return {
    sessionId,
    expiryDays: sec?.recordingExpiryDays ?? null,
    publishedAt: pol?.publishedAt ?? null,
    expiresAt: exp,
    expired: !!exp && exp <= now,
    daysLeft: exp ? Math.max(0, Math.ceil((exp.getTime() - now.getTime()) / 86_400_000)) : null,
  };
}
export async function sweep(now = new Date()) {
  const pols = await prisma.liveRecordingPolicy.findMany({
    where: { publishedAt: { not: null }, unpublishedAt: null },
    take: 2000,
  });
  const secs = await prisma.a43LiveSecurity.findMany({
    where: { sessionId: { in: pols.map((p) => p.sessionId) }, recordingExpiryDays: { not: null } },
  });
  let unpublished = 0,
    warned = 0;
  for (const s of secs) {
    const p = pols.find((x) => x.sessionId === s.sessionId)!;
    const exp = recordingExpiresAt(p.publishedAt!, s.recordingExpiryDays);
    if (!exp) continue;
    const sess = await prisma.liveClassSession.findUnique({
      where: { id: s.sessionId },
      select: { hostUserId: true, title: true },
    });
    if (exp <= now) {
      await prisma.liveRecordingPolicy.update({
        where: { sessionId: s.sessionId },
        data: { unpublishedAt: now, expiresAt: exp },
      });
      unpublished++;
      if (sess)
        await notify(
          sess.hostUserId,
          "Recording expired",
          `The recording of "${sess.title}" is no longer available to learners.`,
        );
    } else if (exp.getTime() - now.getTime() < 7 * 86_400_000 && sess) {
      await notify(
        sess.hostUserId,
        "Recording expires soon",
        `The recording of "${sess.title}" expires on ${exp.toISOString().slice(0, 10)}.`,
      );
      warned++;
    }
  }
  return { unpublished, warned };
}
