// A43 MOB008 — mobile notifications: grouped feed (Today / Yesterday / This week), unread badge, mark read, and web-push subscription so alerts reach the phone when the app is closed. Sending a real push needs VAPID keys and a push service.
import { prisma } from "./prisma.js";
import { groupNotifications, pushPayload, validPushSubscription } from "./a43-mob-rules.js";
import { fail, type Actor } from "./a43-kit.js";
export async function feed(actor: Actor, opts: { limit?: number; unreadOnly?: boolean } = {}) {
  const rows = await prisma.notification.findMany({
    where: { userId: actor.id, ...(opts.unreadOnly ? { readAt: null } : {}) },
    orderBy: { createdAt: "desc" },
    take: Math.min(opts.limit ?? 50, 200),
    select: { id: true, title: true, body: true, createdAt: true, readAt: true },
  });
  return {
    unread: await prisma.notification.count({ where: { userId: actor.id, readAt: null } }),
    groups: groupNotifications(rows),
  };
}
export async function markRead(actor: Actor, ids: string[] | "all") {
  const r = await prisma.notification.updateMany({
    where: { userId: actor.id, readAt: null, ...(ids === "all" ? {} : { id: { in: ids } }) },
    data: { readAt: new Date() },
  });
  return { marked: r.count };
}
export async function subscribe(
  actor: Actor,
  s: { endpoint: string; keys: { p256dh: string; auth: string } },
) {
  const p = validPushSubscription(s);
  if (p) fail(400, p);
  await prisma.a43PushSubscription.upsert({
    where: { userId_endpoint: { userId: actor.id, endpoint: s.endpoint } },
    create: { userId: actor.id, endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth },
    update: { p256dh: s.keys.p256dh, auth: s.keys.auth },
  });
  return { subscribed: true };
}
export async function unsubscribe(actor: Actor, endpoint: string) {
  const r = await prisma.a43PushSubscription.deleteMany({ where: { userId: actor.id, endpoint } });
  return { removed: r.count };
}
/** Sends to every subscription of the user. webpush is loaded on demand so the app still runs where it is not installed. */
export async function push(userId: string, title: string, body: string, url = "/") {
  const subs = await prisma.a43PushSubscription.findMany({ where: { userId }, take: 10 });
  if (!subs.length) return { sent: 0, reason: "no subscriptions" };
  const pub = process.env.VAPID_PUBLIC_KEY,
    priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return { sent: 0, reason: "VAPID keys are not configured" };
  let wp: {
    setVapidDetails: (...a: string[]) => void;
    sendNotification: (s: unknown, p: string) => Promise<unknown>;
  };
  try {
    const name = "web-push";
    wp = (await import(name)).default;
  } catch {
    return { sent: 0, reason: "the web-push package is not installed" };
  }
  wp.setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:admin@example.org", pub, priv);
  let sent = 0;
  for (const s of subs) {
    try {
      await wp.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        pushPayload(title, body, url),
      );
      sent++;
    } catch (e) {
      if ([404, 410].includes((e as { statusCode?: number }).statusCode ?? 0))
        await prisma.a43PushSubscription.delete({ where: { id: s.id } });
    }
  }
  return { sent };
}
export const vapidPublicKey = () => ({
  key: process.env.VAPID_PUBLIC_KEY ?? null,
  enabled: !!process.env.VAPID_PUBLIC_KEY && !!process.env.VAPID_PRIVATE_KEY,
});
