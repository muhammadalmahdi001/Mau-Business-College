// A45 INTG016 — SMS gateway integration: a text is sent only to a valid Kenyan mobile number, within the segment and daily limits, never to someone who opted out (except urgent notices), with the number masked in logs; the gateway is a replaceable transport, and with no gateway configured the service says so instead of pretending.
import { prisma } from "./prisma.js";
import { kenyanMsisdn, smsDecision, smsSegments, maskMsisdn } from "./a45-intg-rules.js";
import { reportOutcome } from "./integration-failure-alerts-service.js";
import {
  fail,
  audit,
  bounded,
  env,
  asUrl,
  realHttp,
  configured,
  notConfigured,
  mustRegistryIntg,
  mustViewIntg,
  type Actor,
  type Http,
} from "./a45-intg-kit.js";

export type SmsTransport = (
  to: string,
  text: string,
) => Promise<{ ok: boolean; providerRef?: string; reason?: string }>;
export const gatewayTransport =
  (http: Http = realHttp): SmsTransport =>
  async (to, text) => {
    const r = await http(`${asUrl(env("SMS_GATEWAY_URL"))}/send`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${env("SMS_GATEWAY_KEY")}`,
      },
      body: JSON.stringify({ to, text, from: env("SMS_SENDER_ID") || undefined }),
    });
    if (r.status < 200 || r.status >= 300)
      return { ok: false, reason: `Gateway answered ${r.status}` };
    let ref: string | undefined;
    try {
      ref = String(JSON.parse(r.body).id ?? "");
    } catch {
      /* optional */
    }
    return { ok: true, providerRef: ref };
  };
export const isConfigured = () => configured(["SMS_GATEWAY_URL", "SMS_GATEWAY_KEY"]);
export async function send(
  actor: Actor,
  i: { userId: string; text: string; urgent?: boolean },
  transport?: SmsTransport,
  now = new Date(),
) {
  mustRegistryIntg(actor);
  const t = transport ?? (isConfigured() ? gatewayTransport() : null);
  if (!t) return notConfigured("The SMS gateway", "SMS_GATEWAY_URL and SMS_GATEWAY_KEY");
  const u = await prisma.user.findUnique({
    where: { id: i.userId },
    select: { id: true, phone: true, isActive: true },
  });
  if (!u || !u.isActive) return fail(404, "Recipient not found.");
  const to = u.phone ? kenyanMsisdn(u.phone) : null;
  const [opt, today] = await Promise.all([
    prisma.a45IntgSmsOptOut.findFirst({ where: { userId: u.id } }),
    prisma.a45IntgSmsLog.count({
      where: {
        userId: u.id,
        status: "sent",
        createdAt: { gte: new Date(now.getTime() - 86_400_000) },
      },
    }),
  ]);
  const d = smsDecision({
    to,
    text: i.text,
    optedOut: !!opt,
    sentToday: today,
    dailyCap: bounded(Number(env("SMS_DAILY_CAP") || 3), 3, 1, 50),
    urgent: i.urgent,
  });
  const tail = to ? maskMsisdn(to) : "none";
  if (!d.ok) {
    await prisma.a45IntgSmsLog.create({
      data: {
        actorId: actor.id,
        userId: u.id,
        msisdnTail: tail,
        segments: d.segments,
        status: "blocked",
        reason: d.reason ?? null,
      },
    });
    return { sent: false, reason: d.reason, segments: d.segments };
  }
  let r: { ok: boolean; providerRef?: string; reason?: string };
  try {
    r = await t(to as string, i.text.trim());
  } catch (e) {
    r = { ok: false, reason: String((e as Error).message).slice(0, 200) };
  }
  await prisma.a45IntgSmsLog.create({
    data: {
      actorId: actor.id,
      userId: u.id,
      msisdnTail: tail,
      segments: d.segments,
      status: r.ok ? "sent" : "failed",
      reason: r.reason ?? null,
      providerRef: r.providerRef ?? null,
    },
  });
  await reportOutcome("sms", r.ok, r.reason);
  return { sent: r.ok, reason: r.reason ?? null, segments: d.segments };
}
export const preview = (text: string) => {
  const s = smsSegments(text);
  return { ...s, tooLong: s.segments > 3 };
};
export async function optOut(userId: string, out: boolean) {
  const hit = await prisma.a45IntgSmsOptOut.findFirst({ where: { userId } });
  if (out && !hit) await prisma.a45IntgSmsOptOut.create({ data: { userId } });
  if (!out && hit) await prisma.a45IntgSmsOptOut.delete({ where: { id: hit.id } });
  return { optedOut: out };
}
export async function myStatus(userId: string) {
  return {
    optedOut: !!(await prisma.a45IntgSmsOptOut.findFirst({ where: { userId } })),
    gatewayConfigured: isConfigured(),
  };
}
export async function log(actor: Actor, limit = 100) {
  mustViewIntg(actor);
  return prisma.a45IntgSmsLog.findMany({
    orderBy: { createdAt: "desc" },
    take: bounded(limit, 100, 1, 500),
  });
}
export async function stats(actor: Actor, days = 30, now = new Date()) {
  mustViewIntg(actor);
  const g = await prisma.a45IntgSmsLog.groupBy({
    by: ["status"],
    where: { createdAt: { gte: new Date(now.getTime() - bounded(days, 30, 1, 366) * 86_400_000) } },
    _count: { _all: true },
    _sum: { segments: true },
  });
  await audit(actor.id, "intg.sms.stats", "A45IntgSmsLog", "stats", {});
  return g.map((x) => ({
    status: x.status,
    messages: x._count._all,
    segments: x._sum.segments ?? 0,
  }));
}
