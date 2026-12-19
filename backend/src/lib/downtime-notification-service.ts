// A41 REL016 — downtime notifications. For every scheduled maintenance window the sweep sends an announcement when it is planned, a reminder 24 hours and 1 hour before, a notice when it starts and one when it ends, to every active user, once each (the notice log has a unique key per window and kind, so two servers cannot both send). Cancelling a window sends a cancellation. `upcoming` feeds the banner shown to signed-in users within 72 hours.
import { prisma } from "./prisma.js";
import { chunk, type Actor } from "./a41-kit.js";
import { noticeDue, noticeText } from "./a41-rel-rules.js";
async function send(windowId: string, kind: string, text: { title: string; body: string }) {
  try {
    await prisma.maintenanceNoticeLog.create({ data: { windowId, kind, recipients: 0 } });
  } catch {
    return 0;
  }
  const users = await prisma.user.findMany({
    where: { isActive: true },
    select: { id: true },
    take: 50000,
  });
  let n = 0;
  for (const part of chunk(users, 1000)) {
    await prisma.notification.createMany({
      data: part.map((u) => ({
        userId: u.id,
        channel: "in_app",
        title: text.title,
        body: text.body,
        sentAt: new Date(),
      })),
    });
    n += part.length;
  }
  await prisma.maintenanceNoticeLog.update({
    where: { windowId_kind: { windowId, kind } },
    data: { recipients: n },
  });
  return n;
}
export async function sweep(now = new Date()) {
  const metas = await prisma.maintenanceWindowMeta.findMany({
    where: { status: { in: ["scheduled", "active"] } },
    take: 50,
  });
  let sent = 0;
  const done: { windowId: string; kind: string; recipients: number }[] = [];
  for (const m of metas) {
    const w = await prisma.maintenanceWindow.findUnique({ where: { id: m.windowId } });
    if (!w || w.endsAt < new Date(now.getTime() - 6 * 3_600_000)) continue;
    const logged = new Set(
      (
        await prisma.maintenanceNoticeLog.findMany({
          where: { windowId: m.windowId },
          select: { kind: true },
        })
      ).map((l) => l.kind),
    );
    const kinds = [
      ...(logged.has("announce") ? [] : ["announce"]),
      ...noticeDue({ startsAt: w.startsAt, endsAt: w.endsAt, status: m.status }, logged, now),
    ];
    for (const k of kinds) {
      const n = await send(
        m.windowId,
        k,
        noticeText(k, { startsAt: w.startsAt, endsAt: w.endsAt, reason: w.message }),
      );
      if (n) {
        sent += n;
        done.push({ windowId: m.windowId, kind: k, recipients: n });
      }
    }
    if (m.status === "scheduled" && w.startsAt <= now)
      await prisma.maintenanceWindowMeta.update({
        where: { windowId: m.windowId },
        data: { status: "active" },
      });
    if (m.status === "active" && w.endsAt <= now)
      await prisma.maintenanceWindowMeta.update({
        where: { windowId: m.windowId },
        data: { status: "completed", closedAt: now },
      });
  }
  return { notices: done, sent };
}
export const cancelled = (windowId: string) =>
  send(windowId, "cancelled", {
    title: "Maintenance cancelled",
    body: "The planned maintenance has been cancelled. The portal stays available.",
  });
export async function upcoming(_actor: Actor, now = new Date()) {
  const ws = await prisma.maintenanceWindow.findMany({
    where: {
      active: true,
      endsAt: { gt: now },
      startsAt: { lt: new Date(now.getTime() + 72 * 3_600_000) },
    },
    orderBy: { startsAt: "asc" },
    take: 5,
  });
  return ws.map((w) => ({
    id: w.id,
    startsAt: w.startsAt,
    endsAt: w.endsAt,
    message: w.message,
    startsInMinutes: Math.max(0, Math.round((w.startsAt.getTime() - now.getTime()) / 60_000)),
    active: w.startsAt <= now,
  }));
}
export async function log(windowId: string) {
  return prisma.maintenanceNoticeLog.findMany({ where: { windowId }, orderBy: { sentAt: "asc" } });
}
