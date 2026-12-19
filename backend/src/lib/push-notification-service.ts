// A35 COM004 — push notifications: Web Push subscriptions per device, a sender that encrypts and signs through the `web-push` package when it is installed and VAPID keys are set, and automatic removal of dead subscriptions. BLACK: no browser, push service or `web-push` package is available here; only the subscription rules, payload shaping and the pipeline path (with a fake sender) are tested.
import { prisma } from "./prisma.js";
import { pushPayload, pushSubscriptionProblem } from "./a35-com-rules.js";
import { deliver, setPushTransport } from "./delivery-core.js";
import { audit, fail } from "./a35-kit.js";

export const pushStatus = (env: NodeJS.ProcessEnv = process.env) => ({
  configured: !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY),
  publicKey: env.VAPID_PUBLIC_KEY ?? null,
});
export async function subscribe(
  userId: string,
  s: { endpoint: string; p256dh: string; authKey: string; userAgent?: string | null },
) {
  const bad = pushSubscriptionProblem(s);
  if (bad) fail(400, bad);
  if (
    (await prisma.pushSubscription.count({ where: { userId, revokedAt: null } })) >= 8 &&
    !(await prisma.pushSubscription.findUnique({ where: { endpoint: s.endpoint } }))
  )
    fail(409, "You can register at most 8 devices; remove one first.");
  const row = await prisma.pushSubscription.upsert({
    where: { endpoint: s.endpoint },
    create: {
      userId,
      endpoint: s.endpoint,
      p256dh: s.p256dh,
      authKey: s.authKey,
      userAgent: s.userAgent?.slice(0, 200) ?? null,
    },
    update: { userId, p256dh: s.p256dh, authKey: s.authKey, revokedAt: null, failedCount: 0 },
  });
  await audit(userId, "COMM_PUSH_SUBSCRIBED", "PushSubscription", row.id);
  return { id: row.id };
}
export async function unsubscribe(userId: string, endpoint: string) {
  const r = await prisma.pushSubscription.updateMany({
    where: { userId, endpoint, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return { removed: r.count };
}
export const myDevices = (userId: string) =>
  prisma.pushSubscription.findMany({
    where: { userId, revokedAt: null },
    select: { id: true, userAgent: true, createdAt: true },
    take: 10,
  });
export async function sendPushToUser(
  userId: string,
  m: { title: string; body: string; category?: string; priority?: "normal" | "urgent" },
  actor: { id: string; role: string },
) {
  if (
    ![
      "SUPER_ADMIN",
      "ICT_ADMIN",
      "REGISTRAR",
      "PRINCIPAL",
      "TRAINER",
      "EXAMINATION_OFFICER",
    ].includes(actor.role)
  )
    fail(403, "You can't send push notifications.");
  const r = await deliver({
    userId,
    title: m.title,
    body: m.body,
    category: m.category ?? "announcement",
    priority: m.priority,
    channels: ["push"],
  });
  await audit(actor.id, "COMM_PUSH_SENT", "User", userId, { status: r[0]?.status });
  return r[0];
}
/** Called once at start-up: installs the real sender if the package and keys exist; otherwise pushes report "not configured" honestly. */
export async function installPushTransport(env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return false;
  const spec = "web-push";
  const wp = (await import(/* @vite-ignore */ spec).catch(() => null)) as { default?: any } | null;
  const webpush = wp?.default ?? wp;
  if (!webpush?.sendNotification) return false;
  webpush.setVapidDetails(
    env.VAPID_SUBJECT ?? "mailto:admin@localhost",
    env.VAPID_PUBLIC_KEY,
    env.VAPID_PRIVATE_KEY,
  );
  setPushTransport(async (i) => {
    const subs = await prisma.pushSubscription.findMany({
      where: { userId: i.to, revokedAt: null },
      take: 8,
    });
    if (!subs.length) return { sent: false, reason: "No device is registered for push." };
    let ok = 0;
    let last = "";
    for (const s of subs) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.authKey } },
          pushPayload(i.title, i.body),
          { TTL: 3600 },
        );
        ok++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        last = `Push service returned ${code ?? "an error"}`;
        if (code === 404 || code === 410)
          await prisma.pushSubscription.update({
            where: { id: s.id },
            data: { revokedAt: new Date() },
          });
        else
          await prisma.pushSubscription.update({
            where: { id: s.id },
            data: { failedCount: { increment: 1 } },
          });
      }
    }
    return ok ? { sent: true } : { sent: false, reason: last || "Push failed" };
  });
  return true;
}
