// A43 LIVE023 — late-join tracking: records when each learner first joins relative to the start, classifies on time / late / very late, and lists repeat late-comers so the trainer can follow up.
import { prisma } from "./prisma.js";
import { lateJoin } from "./a43-live-rules.js";
import {
  mustHost,
  mustJoin,
  logEvent,
  enrolledUserIds,
  displayNameOf,
} from "./a43-live-support.js";
import type { Actor } from "./a43-kit.js";
export async function recordJoin(actor: Actor, sessionId: string, now = new Date()) {
  const s = await mustJoin(actor, sessionId);
  const first = await prisma.a43LiveEvent.findFirst({
    where: { sessionId, userId: actor.id, kind: "join" },
    orderBy: { at: "asc" },
  });
  const at = first?.at ?? now;
  if (!first) await logEvent(sessionId, actor.id, "join", { via: "tracker" }, now);
  return { sessionId, ...lateJoin(s.scheduledAt, at) };
}
export async function forSession(actor: Actor, sessionId: string) {
  const s = await mustHost(actor, sessionId);
  const joins = await prisma.a43LiveEvent.findMany({
    where: { sessionId, kind: "join" },
    orderBy: { at: "asc" },
    take: 20000,
  });
  const first = new Map<string, Date>();
  for (const j of joins) if (!first.has(j.userId)) first.set(j.userId, j.at);
  const out = [];
  for (const u of await enrolledUserIds(s.courseId)) {
    const at = first.get(u);
    out.push({
      userId: u,
      name: await displayNameOf(u),
      joinedAt: at ?? null,
      ...(at ? lateJoin(s.scheduledAt, at) : { minutesLate: null, status: "absent" }),
    });
  }
  return out.sort((a, b) => (b.minutesLate ?? -1) - (a.minutesLate ?? -1));
}
export async function repeatLate(actor: Actor, courseId: string, minTimes = 3) {
  const ss = await prisma.liveClassSession.findMany({
    where: { courseId, status: "ENDED" },
    orderBy: { scheduledAt: "desc" },
    take: 12,
    select: { id: true, scheduledAt: true },
  });
  const count = new Map<string, number>();
  for (const s of ss) {
    const j = await prisma.a43LiveEvent.findMany({
      where: { sessionId: s.id, kind: "join" },
      orderBy: { at: "asc" },
      take: 5000,
    });
    const seen = new Set<string>();
    for (const e of j) {
      if (seen.has(e.userId)) continue;
      seen.add(e.userId);
      if (lateJoin(s.scheduledAt, e.at).status !== "on_time")
        count.set(e.userId, (count.get(e.userId) ?? 0) + 1);
    }
  }
  void actor;
  const out = [];
  for (const [u, n] of count)
    if (n >= minTimes)
      out.push({ userId: u, name: await displayNameOf(u), lateCount: n, of: ss.length });
  return out.sort((a, b) => b.lateCount - a.lateCount);
}
