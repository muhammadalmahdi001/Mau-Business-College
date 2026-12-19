// A35 COM — the one delivery pipeline: decide per channel (consent, preferences, quiet hours, bounces), drop duplicates, record every attempt in NotificationDelivery, and hand the message to a channel transport. Anything that notifies people should call `deliver`; the old `dispatchNotification` is wired in through hooks.
import { prisma } from "./prisma.js";
import { redactSubject } from "./subject-redaction.js";
import {
  dispatchRaw,
  setDispatchHooks,
  type DispatchInput,
  type DispatchResult,
} from "./notify.js";
import {
  DEFAULT_QUIET,
  MAX_ATTEMPTS,
  addressKey,
  afterFailure,
  classifyFailure,
  contentRef,
  decideChannel,
  dedupeKeyOf,
  isDuplicate,
  pickTemplate,
  renderTemplate,
  suppressionBlock,
  DEDUPE_WINDOW_MIN,
  type Channel,
  type Consent,
  type Quiet,
} from "./a35-com-rules.js";

export type Transport = (i: DispatchInput & { userId?: string | null }) => Promise<DispatchResult>;
let transport: Transport = (i) =>
  i.channel === "push" ? pushTransport({ ...i, title: redactSubject(i.title) }) : dispatchRaw(i);
/** Tests (and a future provider) swap the transport; nothing else needs to change. */
export const setTransport = (t: Transport | null) => {
  transport =
    t ??
    ((i) =>
      i.channel === "push"
        ? pushTransport({ ...i, title: redactSubject(i.title) })
        : dispatchRaw(i));
};
let pushImpl: Transport = async () => ({
  sent: false,
  reason: "Push is not configured (VAPID keys and the web-push package are needed)",
});
export const setPushTransport = (t: Transport) => {
  pushImpl = t;
};
const pushTransport: Transport = (i) => pushImpl(i);

export type DeliverInput = {
  userId: string;
  title: string;
  body: string;
  category?: string;
  priority?: "normal" | "urgent";
  channels?: Channel[];
  ref?: string;
  dedupeWindowMin?: number;
  now?: Date;
  template?: { key: string; vars: Record<string, string | number> };
  allowInactive?: boolean;
};
export type DeliverResult = {
  channel: string;
  status: string;
  reason?: string | null;
  deliveryId?: string;
};
export const DEFAULT_CHANNELS: Channel[] = ["in_app", "email"];

async function context(userId: string) {
  const [user, pref, consent, qh, pref2, push] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, phone: true, isActive: true },
    }),
    prisma.notificationPreference.findUnique({ where: { userId } }),
    prisma.consentRecord.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.userQuietHours.findUnique({ where: { userId } }),
    prisma.studentPreference.findFirst({
      where: { studentUserId: userId },
      select: { language: true },
    }),
    prisma.pushSubscription.count({ where: { userId, revokedAt: null } }),
  ]);
  const quiet: Quiet = qh
    ? {
        enabled: qh.enabled,
        startHour: qh.startHour,
        endHour: qh.endHour,
        utcOffsetMinutes: qh.utcOffsetMinutes,
      }
    : DEFAULT_QUIET;
  return {
    user,
    pref,
    consent: consent as Consent[],
    quiet,
    language: pref2?.language ?? "en",
    push,
  };
}
const addressOf = (channel: string, c: Awaited<ReturnType<typeof context>>) =>
  channel === "email"
    ? (c.user?.email ?? null)
    : channel === "sms"
      ? (c.user?.phone ?? null)
      : channel === "push"
        ? c.push
          ? "push-subscription"
          : null
        : null;

export async function deliver(i: DeliverInput): Promise<DeliverResult[]> {
  const now = i.now ?? new Date();
  const category = i.category ?? "system";
  const priority = i.priority ?? "normal";
  const c = await context(i.userId);
  if (!c.user || (!c.user.isActive && !i.allowInactive))
    return [{ channel: "*", status: "suppressed", reason: "The account is inactive or missing." }];
  const templates = i.template
    ? await prisma.notificationTemplate.findMany({ where: { key: i.template.key } })
    : [];
  const sup = await prisma.notificationSuppression.findMany({
    where: {
      liftedAt: null,
      address: { in: [c.user.email, c.user.phone].filter(Boolean) as string[] },
    },
  });
  const out: DeliverResult[] = [];
  for (const channel of i.channels ?? DEFAULT_CHANNELS) {
    let title = i.title,
      body = i.body;
    if (i.template) {
      const t = pickTemplate(
        templates.map((x) => ({ ...x, placeholders: x.placeholders as string[] })),
        c.language,
        channel,
      );
      if (t) {
        const r = renderTemplate(t, i.template.vars);
        if (r.missing.length) {
          out.push({
            channel,
            status: "suppressed",
            reason: `Template ${t.key} is missing: ${r.missing.join(", ")}`,
          });
          continue;
        }
        title = r.subject ?? title;
        body = r.body;
      }
    }
    const address = addressOf(channel, c);
    const suppressedMsg = suppressionBlock(sup, channel, address);
    const d = decideChannel({
      channel,
      category,
      priority,
      pref: c.pref
        ? {
            inApp: c.pref.inApp,
            email: c.pref.email,
            sms: c.pref.sms,
            mutedCategories: c.pref.mutedCategories,
          }
        : null,
      consent: c.consent,
      quiet: c.quiet,
      now,
      suppressed: !!suppressedMsg,
      hasAddress: channel === "in_app" || !!address,
    });
    const key = dedupeKeyOf(i.userId, channel, category, i.ref ?? contentRef(title, body));
    const prior = await prisma.notificationDelivery.findMany({
      where: {
        dedupeKey: key,
        status: { in: ["queued", "deferred", "sending", "sent"] },
        createdAt: {
          gte: new Date(now.getTime() - (i.dedupeWindowMin ?? DEDUPE_WINDOW_MIN) * 60_000),
        },
      },
      select: { createdAt: true },
      take: 3,
    });
    if (
      isDuplicate(
        prior.map((p) => p.createdAt),
        now,
        i.dedupeWindowMin ?? DEDUPE_WINDOW_MIN,
      )
    ) {
      const row = await prisma.notificationDelivery.create({
        data: {
          userId: i.userId,
          channel,
          address,
          title,
          body,
          category,
          priority,
          status: "suppressed",
          lastError: "duplicate",
          dedupeKey: key + "#dup",
        },
      });
      out.push({ channel, status: "suppressed", reason: "duplicate", deliveryId: row.id });
      continue;
    }
    const base = {
      userId: i.userId,
      channel,
      address,
      title,
      body,
      category,
      priority,
      dedupeKey: key,
    };
    if (!d.send && !d.defer) {
      const row = await prisma.notificationDelivery.create({
        data: { ...base, status: "suppressed", lastError: d.reason, dedupeKey: key + "#sup" },
      });
      out.push({ channel, status: "suppressed", reason: d.reason, deliveryId: row.id });
      continue;
    }
    if (d.defer) {
      const row = await prisma.notificationDelivery.create({
        data: {
          ...base,
          status: "deferred",
          nextAttemptAt: d.deferUntil,
          scheduledFor: d.deferUntil,
          lastError: d.reason,
        },
      });
      out.push({ channel, status: "deferred", reason: d.reason, deliveryId: row.id });
      continue;
    }
    const row = await prisma.notificationDelivery.create({ data: { ...base, status: "queued" } });
    out.push({ channel, ...(await attempt(row.id, now)) });
  }
  return out;
}
/** One attempt on a stored delivery. In-app needs no transport: it is the Notification row itself. */
export async function attempt(
  deliveryId: string,
  now = new Date(),
): Promise<{ status: string; reason?: string | null; deliveryId: string }> {
  const d = await prisma.notificationDelivery.findUnique({ where: { id: deliveryId } });
  if (!d) throw Object.assign(new Error("Delivery not found."), { status: 404 });
  if (!["queued", "failed", "deferred"].includes(d.status)) return { status: d.status, deliveryId };
  const attempts = d.attempts + 1;
  await prisma.notificationDelivery.update({
    where: { id: d.id },
    data: { status: "sending", attempts, updatedAt: now },
  });
  let r: DispatchResult;
  if (d.channel === "in_app") {
    const n = await prisma.notification.create({
      data: { userId: d.userId!, channel: "in_app", title: d.title, body: d.body, sentAt: now },
    });
    await prisma.notificationDelivery.update({
      where: { id: d.id },
      data: { notificationId: n.id },
    });
    r = { sent: true };
  } else if (!d.address && d.channel !== "push") r = { sent: false, reason: "Invalid address" };
  else
    r = await transport({
      channel: d.channel as Channel,
      to: d.channel === "push" ? d.userId! : d.address!,
      title: d.title,
      body: d.body,
      userId: d.userId,
    }).catch((e) => ({ sent: false, reason: e instanceof Error ? e.message : "transport error" }));
  if (r.sent) {
    await prisma.notificationDelivery.update({
      where: { id: d.id },
      data: { status: "sent", sentAt: now, lastError: null, nextAttemptAt: null, updatedAt: now },
    });
    return { status: "sent", deliveryId: d.id };
  }
  const kind = classifyFailure(r.reason);
  const f = afterFailure(attempts, kind, now);
  await prisma.notificationDelivery.update({
    where: { id: d.id },
    data: {
      status: f.status,
      lastError: r.reason ?? "failed",
      nextAttemptAt: f.nextAttemptAt,
      updatedAt: now,
    },
  });
  if (kind !== "transient" && d.address)
    await suppress(
      d.channel,
      d.address,
      kind === "bounce" ? "bounce" : "invalid",
      r.reason ?? null,
    );
  return { status: f.status, reason: r.reason, deliveryId: d.id };
}
export async function suppress(
  channel: string,
  address: string,
  reason: string,
  detail: string | null,
) {
  const a = addressKey(channel, address);
  return prisma.notificationSuppression.upsert({
    where: { channel_address: { channel, address: a } },
    create: { channel, address: a, reason, detail },
    update: { reason, detail, liftedAt: null },
  });
}
/** Registers the gate and observer on the old `dispatchNotification` path so every direct caller is tracked, retried and bounce-aware. Call once at start-up. */
export function registerDeliveryHooks() {
  setDispatchHooks({
    gate: async (i) => {
      if (i.channel === "in_app") return null;
      const a = addressKey(i.channel, i.to);
      const s = await prisma.notificationSuppression.findUnique({
        where: { channel_address: { channel: i.channel, address: a } },
      });
      return s && !s.liftedAt ? "This address bounced earlier and is suppressed." : null;
    },
    observe: async (i, r) => {
      if (i.channel === "in_app") return;
      const now = new Date();
      const kind = r.sent ? null : classifyFailure(r.reason);
      if (!r.sent && r.reason && /not configured/i.test(r.reason)) {
        await prisma.notificationDelivery.create({
          data: {
            channel: i.channel,
            address: i.to,
            title: i.title,
            body: i.body,
            status: "dead",
            attempts: 1,
            lastError: r.reason,
            category: "system",
            dedupeKey: `direct|${i.channel}|${i.to}|${contentRef(i.title, i.body)}|${now.getTime()}`,
          },
        });
        return;
      }
      const f = r.sent
        ? { status: "sent", nextAttemptAt: null as Date | null }
        : afterFailure(1, kind!, now);
      await prisma.notificationDelivery.create({
        data: {
          channel: i.channel,
          address: i.to,
          title: i.title,
          body: i.body,
          status: f.status,
          attempts: 1,
          lastError: r.reason ?? null,
          nextAttemptAt: f.nextAttemptAt,
          sentAt: r.sent ? now : null,
          category: "system",
          dedupeKey: `direct|${i.channel}|${i.to}|${contentRef(i.title, i.body)}|${now.getTime()}`,
        },
      });
      if (kind && kind !== "transient")
        await suppress(i.channel, i.to, kind === "bounce" ? "bounce" : "invalid", r.reason ?? null);
    },
  });
}
export { MAX_ATTEMPTS };
