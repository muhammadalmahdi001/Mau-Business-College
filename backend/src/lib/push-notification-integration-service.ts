// A45 INTG017 — push-notification integration: a message is validated (short title and body, in-app or https link) and sent to each of a person's active browser subscriptions; the push service's answer decides the result: expired subscriptions are revoked, rate limits are retried later, and a subscription that keeps failing is switched off.
import { prisma } from "./prisma.js";
import {
  pushPayloadProblems,
  pushBody,
  pushOutcome,
  PUSH_MAX_FAILS,
  type PushIn,
} from "./a45-intg-rules.js";
import { reportOutcome } from "./integration-failure-alerts-service.js";
import {
  fail,
  bounded,
  env,
  configured,
  notConfigured,
  mustRegistryIntg,
  mustViewIntg,
  type Actor,
} from "./a45-intg-kit.js";

export type PushSub = { id: string; endpoint: string; p256dh: string; authKey: string };
export type PushTransport = (sub: PushSub, body: string) => Promise<number>;
export const isConfigured = () =>
  configured(["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"]);
export const webPushTransport: PushTransport = async (sub, body) => {
  const mod = "web-push";
  const wp = (await import(mod)).default as {
    setVapidDetails(s: string, p: string, k: string): void;
    sendNotification(sub: unknown, body: string, o: unknown): Promise<{ statusCode: number }>;
  };
  wp.setVapidDetails(env("VAPID_SUBJECT"), env("VAPID_PUBLIC_KEY"), env("VAPID_PRIVATE_KEY"));
  try {
    const r = await wp.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.authKey } },
      body,
      { TTL: 3600, timeout: 8000 },
    );
    return r.statusCode;
  } catch (e) {
    const code = (e as { statusCode?: number }).statusCode;
    if (code) return code;
    throw e;
  }
};
export function publicKey() {
  return isConfigured()
    ? { publicKey: env("VAPID_PUBLIC_KEY") }
    : notConfigured("Push notifications", "VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT");
}
export async function send(
  actor: Actor | null,
  userId: string,
  msg: PushIn,
  transport?: PushTransport,
) {
  if (actor) mustRegistryIntg(actor);
  const t = transport ?? (isConfigured() ? webPushTransport : null);
  if (!t)
    return notConfigured(
      "Push notifications",
      "VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT",
    );
  const probs = pushPayloadProblems(msg);
  if (probs.length) return fail(400, probs[0]);
  const subs = await prisma.pushSubscription.findMany({
    where: { userId, revokedAt: null },
    take: 10,
  });
  if (!subs.length)
    return {
      delivered: 0,
      subscriptions: 0,
      note: "This person has not turned on push notifications.",
    };
  const body = pushBody(msg);
  let delivered = 0;
  const outcomes: Record<string, number> = {};
  for (const s of subs) {
    let out: ReturnType<typeof pushOutcome>;
    let reason: string | null = null;
    try {
      out = pushOutcome(
        await t({ id: s.id, endpoint: s.endpoint, p256dh: s.p256dh, authKey: s.authKey }, body),
      );
    } catch (e) {
      out = "retry";
      reason = String((e as Error).message).slice(0, 200);
    }
    outcomes[out] = (outcomes[out] ?? 0) + 1;
    if (out === "sent") {
      delivered++;
      if (s.failedCount)
        await prisma.pushSubscription.update({ where: { id: s.id }, data: { failedCount: 0 } });
    } else if (out === "gone")
      await prisma.pushSubscription.update({
        where: { id: s.id },
        data: { revokedAt: new Date() },
      });
    else {
      const fc = s.failedCount + 1;
      await prisma.pushSubscription.update({
        where: { id: s.id },
        data: { failedCount: fc, ...(fc >= PUSH_MAX_FAILS ? { revokedAt: new Date() } : {}) },
      });
    }
    await prisma.a45IntgPushLog.create({
      data: { userId, subscriptionId: s.id, title: msg.title.slice(0, 80), status: out, reason },
    });
  }
  await reportOutcome("push", delivered > 0 || (outcomes.gone ?? 0) === subs.length);
  return { delivered, subscriptions: subs.length, outcomes };
}
export async function log(actor: Actor, limit = 100) {
  mustViewIntg(actor);
  return prisma.a45IntgPushLog.findMany({
    orderBy: { createdAt: "desc" },
    take: bounded(limit, 100, 1, 500),
  });
}
export async function stats(actor: Actor, days = 30, now = new Date()) {
  mustViewIntg(actor);
  const g = await prisma.a45IntgPushLog.groupBy({
    by: ["status"],
    where: { createdAt: { gte: new Date(now.getTime() - bounded(days, 30, 1, 366) * 86_400_000) } },
    _count: { _all: true },
  });
  return {
    configured: isConfigured(),
    outcomes: g.map((x) => ({ status: x.status, count: x._count._all })),
  };
}
