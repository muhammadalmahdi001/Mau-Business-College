// A43 LIVE037 — meeting access security: passcode (hashed), waiting room, enrolled-only with an optional email-domain allow-list, a capacity cap (70) and host lock; every join runs through one decision and denials are logged.
import { prisma } from "./prisma.js";
import { hashPasscode, joinDecision, securityProblems } from "./a43-live-rules.js";
import { mustHost, sessionCtx, logEvent, isHostLike } from "./a43-live-support.js";
import { fail, audit, notify, canAccessCourseContent, type Actor } from "./a43-kit.js";
export async function configure(
  actor: Actor,
  sessionId: string,
  i: {
    passcode?: string | null;
    waitingRoom?: boolean;
    enrolledOnly?: boolean;
    allowedEmailDomains?: string[];
    maxParticipants?: number;
  },
) {
  await mustHost(actor, sessionId);
  const cur = await prisma.a43LiveSecurity.findUnique({ where: { sessionId } });
  const next = {
    maxParticipants: i.maxParticipants ?? cur?.maxParticipants ?? 70,
    allowedEmailDomains: i.allowedEmailDomains ?? (cur?.allowedEmailDomains as string[]) ?? [],
    recordingExpiryDays: cur?.recordingExpiryDays ?? null,
  };
  const pr = securityProblems(next);
  if (pr.length) fail(400, pr.join(" "));
  if (i.passcode && !/^[\w!@#-]{4,20}$/.test(i.passcode))
    fail(400, "Passcode: 4 to 20 letters, digits or ! @ # - _.");
  const data = {
    waitingRoom: i.waitingRoom ?? cur?.waitingRoom ?? false,
    enrolledOnly: i.enrolledOnly ?? cur?.enrolledOnly ?? true,
    allowedEmailDomains: next.allowedEmailDomains,
    maxParticipants: next.maxParticipants,
    updatedById: actor.id,
    updatedAt: new Date(),
    ...(i.passcode === null
      ? { passcodeHash: null }
      : i.passcode
        ? { passcodeHash: hashPasscode(i.passcode) }
        : {}),
  };
  await (cur
    ? prisma.a43LiveSecurity.update({ where: { sessionId }, data })
    : prisma.a43LiveSecurity.create({ data: { sessionId, ...data } }));
  await audit(actor.id, "live.security", "LiveClassSession", sessionId, {
    waitingRoom: data.waitingRoom,
    enrolledOnly: data.enrolledOnly,
    passcode: i.passcode === undefined ? "unchanged" : i.passcode ? "set" : "removed",
  });
  return status(actor, sessionId);
}
export async function status(actor: Actor, sessionId: string) {
  await mustHost(actor, sessionId);
  const s = await prisma.a43LiveSecurity.findUnique({ where: { sessionId } });
  return {
    sessionId,
    passcode: !!s?.passcodeHash,
    waitingRoom: s?.waitingRoom ?? false,
    enrolledOnly: s?.enrolledOnly ?? true,
    allowedEmailDomains: (s?.allowedEmailDomains as string[]) ?? [],
    maxParticipants: s?.maxParticipants ?? 70,
    locked: !!s?.lockedAt,
  };
}
export async function lock(actor: Actor, sessionId: string, on: boolean) {
  await mustHost(actor, sessionId);
  await prisma.a43LiveSecurity.upsert({
    where: { sessionId },
    create: {
      sessionId,
      allowedEmailDomains: [],
      lockedAt: on ? new Date() : null,
      updatedById: actor.id,
    },
    update: { lockedAt: on ? new Date() : null, updatedById: actor.id },
  });
  return { locked: on };
}
async function currentCount(sessionId: string) {
  const ev = await prisma.a43LiveEvent.findMany({
    where: { sessionId, kind: { in: ["join", "leave"] } },
    orderBy: { at: "asc" },
    take: 20000,
  });
  const on = new Set<string>();
  for (const e of ev) {
    if (e.kind === "join") on.add(e.userId);
    else on.delete(e.userId);
  }
  return on.size;
}
export async function check(actor: Actor, sessionId: string, passcode?: string) {
  const s = await sessionCtx(sessionId);
  const sec = await prisma.a43LiveSecurity.findUnique({ where: { sessionId } });
  const u = await prisma.user.findUnique({ where: { id: actor.id }, select: { email: true } });
  const enrolled = await canAccessCourseContent(actor, s.courseId);
  const d = joinDecision(
    {
      passcodeHash: sec?.passcodeHash ?? null,
      waitingRoom: sec?.waitingRoom ?? false,
      enrolledOnly: sec?.enrolledOnly ?? true,
      allowedEmailDomains: (sec?.allowedEmailDomains as string[]) ?? [],
      maxParticipants: sec?.maxParticipants ?? 70,
      locked: !!sec?.lockedAt,
    },
    {
      enrolled,
      staff: isHostLike(actor, s) && actor.role !== "STUDENT",
      email: u?.email ?? "",
      passcode,
    },
    await currentCount(sessionId),
  );
  if (!d.allow)
    await logEvent(sessionId, actor.id, d.wait ? "waiting" : "join_denied", { reason: d.reason });
  return d;
}
export async function waiting(actor: Actor, sessionId: string) {
  await mustHost(actor, sessionId);
  const ev = await prisma.a43LiveEvent.findMany({
    where: { sessionId, kind: { in: ["waiting", "admitted", "join", "join_denied"] } },
    orderBy: { at: "asc" },
    take: 5000,
  });
  const w = new Map<string, Date>();
  for (const e of ev) {
    if (e.kind === "waiting") w.set(e.userId, e.at);
    else w.delete(e.userId);
  }
  return [...w.entries()].map(([userId, since]) => ({ userId, since }));
}
export async function admit(actor: Actor, sessionId: string, userId: string) {
  await mustHost(actor, sessionId);
  await logEvent(sessionId, userId, "admitted", { by: actor.id });
  await notify(userId, "You can join now", "The host let you into the class.");
  return { admitted: userId };
}
