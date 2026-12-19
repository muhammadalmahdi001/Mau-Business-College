// A43 LIVE024 — session cancellation notifications: cancelling a class (or a single date in a series) tells every enrolled learner with the reason and any make-up date, removes it from calendars, and keeps a notice record.
import { prisma } from "./prisma.js";
import { cancellationMessage } from "./a43-live-rules.js";
import { mustHost, enrolledUserIds, notify } from "./a43-live-support.js";
import { fail, audit, type Actor } from "./a43-kit.js";
export async function cancel(
  actor: Actor,
  sessionId: string,
  input: { reason: string; makeUpAt?: Date | null },
) {
  const s = await mustHost(actor, sessionId);
  if (s.status === "CANCELLED") fail(409, "Already cancelled.");
  if (s.status === "ENDED" || s.status === "LIVE")
    fail(409, "A class that has started cannot be cancelled.");
  if (input.reason.trim().length < 5) fail(400, "Give the learners a reason.");
  const msg = cancellationMessage(s.title, s.scheduledAt, input.reason.trim(), input.makeUpAt);
  await prisma.liveClassSession.update({ where: { id: sessionId }, data: { status: "CANCELLED" } });
  let n = 0;
  for (const u of await enrolledUserIds(s.courseId)) {
    await notify(u, msg.title, msg.body);
    n++;
  }
  const row = await prisma.a43LiveCancelNotice.create({
    data: { sessionId, reason: input.reason.trim().slice(0, 300), notified: n, sentById: actor.id },
  });
  await audit(actor.id, "live.cancel", "LiveClassSession", sessionId, { notified: n });
  return { sessionId, notified: n, noticeId: row.id, message: msg };
}
export async function history(actor: Actor, courseId: string) {
  const ss = await prisma.liveClassSession.findMany({
    where: { courseId },
    select: { id: true, title: true, scheduledAt: true },
  });
  const notices = await prisma.a43LiveCancelNotice.findMany({
    where: { sessionId: { in: ss.map((s) => s.id) } },
    orderBy: { sentAt: "desc" },
    take: 100,
  });
  void actor;
  return notices.map((n) => ({
    ...n,
    title: ss.find((s) => s.id === n.sessionId)?.title,
    was: ss.find((s) => s.id === n.sessionId)?.scheduledAt,
  }));
}
export async function resendReminder(actor: Actor, sessionId: string) {
  const s = await mustHost(actor, sessionId);
  if (s.status !== "CANCELLED") fail(409, "This class is not cancelled.");
  const n = await prisma.a43LiveCancelNotice.findFirst({
    where: { sessionId },
    orderBy: { sentAt: "desc" },
  });
  if (!n) return fail(404, "No notice found.");
  const msg = cancellationMessage(s.title, s.scheduledAt, n.reason);
  let c = 0;
  for (const u of await enrolledUserIds(s.courseId)) {
    await notify(u, msg.title, msg.body);
    c++;
  }
  return { notified: c };
}
