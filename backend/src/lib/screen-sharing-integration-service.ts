// A43 LIVE009 — screen-sharing integration: hosts grant and revoke sharing per participant (learners cannot share unless granted), the grant list is audited, and the join link tells the provider who may share.
import { prisma } from "./prisma.js";
import { mustHost, mustJoin, isHostLike, logEvent, enrolledUserIds } from "./a43-live-support.js";
import { fail, audit, notify, type Actor } from "./a43-kit.js";
export async function grant(actor: Actor, sessionId: string, userId: string) {
  const s = await mustHost(actor, sessionId);
  if (!(await enrolledUserIds(s.courseId)).includes(userId))
    fail(400, "That person is not in this class.");
  const active = await grants(actor, sessionId);
  if (active.length >= 3) fail(409, "At most 3 learners can share at once. Revoke one first.");
  if (active.includes(userId)) return { userId, granted: true };
  await logEvent(sessionId, userId, "screen_grant", { by: actor.id });
  await audit(actor.id, "live.screen_grant", "LiveClassSession", sessionId, { userId });
  await notify(
    userId,
    "You can share your screen",
    `The host allowed you to share your screen in "${s.title}".`,
  );
  return { userId, granted: true };
}
export async function revoke(actor: Actor, sessionId: string, userId: string) {
  await mustHost(actor, sessionId);
  await logEvent(sessionId, userId, "screen_revoke", { by: actor.id });
  return { userId, granted: false };
}
export async function grants(actor: Actor, sessionId: string) {
  await mustJoin(actor, sessionId);
  const ev = await prisma.a43LiveEvent.findMany({
    where: { sessionId, kind: { in: ["screen_grant", "screen_revoke"] } },
    orderBy: { at: "asc" },
    take: 2000,
  });
  const on = new Set<string>();
  for (const e of ev) {
    if (e.kind === "screen_grant") on.add(e.userId);
    else on.delete(e.userId);
  }
  return [...on];
}
export async function mayShare(actor: Actor, sessionId: string) {
  const s = await mustJoin(actor, sessionId);
  if (isHostLike(actor, s)) return { allowed: true, reason: "host" };
  const g = await grants(actor, sessionId);
  return {
    allowed: g.includes(actor.id),
    reason: g.includes(actor.id) ? "granted" : "The host has not allowed you to share.",
  };
}
