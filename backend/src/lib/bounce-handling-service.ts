// A35 COM031 — bounce and delivery-failure handling: a hard bounce or invalid address (from our own failed sends, or a provider webhook) puts the address on a suppression list, marks the affected deliveries "bounced", tells the person to fix their contact details and stops all further sends to that address; staff can lift a suppression once the address is corrected.
import { prisma } from "./prisma.js";
import { addressKey, bounceWebhookOk, classifyFailure } from "./a35-com-rules.js";
import { suppress } from "./delivery-core.js";
import { audit, fail, notify } from "./a35-kit.js";

type Actor = { id: string; role: string };
const STAFF = ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR"];
export async function recordBounce(
  channel: string,
  address: string,
  reason: string,
  source: "webhook" | "staff",
  actorId: string | null = null,
) {
  if (!["email", "sms"].includes(channel)) fail(400, "Bounces apply to email and sms.");
  const kind = classifyFailure(reason) === "transient" ? "bounce" : classifyFailure(reason);
  const a = addressKey(channel, address);
  await suppress(channel, a, kind === "invalid" ? "invalid" : "bounce", reason.slice(0, 300));
  const hit = await prisma.notificationDelivery.updateMany({
    where: { channel, address: a, status: { in: ["queued", "deferred", "failed", "sent"] } },
    data: { status: "bounced", lastError: reason.slice(0, 300), nextAttemptAt: null },
  });
  const owner = await prisma.user.findFirst({
    where: channel === "email" ? { email: { equals: a, mode: "insensitive" } } : { phone: a },
    select: { id: true },
  });
  if (owner)
    await notify(
      owner.id,
      channel === "email"
        ? "We couldn't reach your email address"
        : "We couldn't reach your phone number",
      "Please check and update your contact details so you keep getting college messages.",
    );
  await audit(actorId, "COMM_BOUNCE_RECORDED", "NotificationSuppression", `${channel}:${a}`, {
    source,
    affected: hit.count,
  });
  return { suppressed: true, deliveriesMarked: hit.count, personNotified: !!owner };
}
/** Provider callback: authenticated by a shared secret, never by a login. */
export async function ingestWebhook(
  secretGiven: string | undefined,
  body: { channel?: string; address?: string; reason?: string },
  env: NodeJS.ProcessEnv = process.env,
) {
  if (!bounceWebhookOk(secretGiven, env.BOUNCE_WEBHOOK_SECRET))
    fail(401, "Invalid webhook secret.");
  if (!body.channel || !body.address) return fail(400, "A bounce needs a channel and an address.");
  return recordBounce(
    body.channel,
    body.address,
    body.reason ?? "provider reported a bounce",
    "webhook",
  );
}
export async function listSuppressed(actor: Actor, activeOnly = true) {
  if (!STAFF.includes(actor.role)) fail(403, "You can't see suppressed addresses.");
  return prisma.notificationSuppression.findMany({
    where: activeOnly ? { liftedAt: null } : {},
    orderBy: { createdAt: "desc" },
    take: 300,
  });
}
export async function liftSuppression(channel: string, address: string, actor: Actor) {
  if (!STAFF.includes(actor.role)) fail(403, "You can't lift a suppression.");
  const r = await prisma.notificationSuppression.updateMany({
    where: { channel, address: addressKey(channel, address), liftedAt: null },
    data: { liftedAt: new Date() },
  });
  if (!r.count) fail(404, "That address is not suppressed.");
  await audit(
    actor.id,
    "COMM_SUPPRESSION_LIFTED",
    "NotificationSuppression",
    `${channel}:${addressKey(channel, address)}`,
  );
  return { lifted: true };
}
export async function myAddressHealth(userId: string) {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, phone: true },
  });
  const sup = await prisma.notificationSuppression.findMany({
    where: {
      liftedAt: null,
      address: { in: [u?.email?.toLowerCase(), u?.phone].filter(Boolean) as string[] },
    },
  });
  return {
    email: { address: u?.email ?? null, suppressed: sup.some((s) => s.channel === "email") },
    sms: { address: u?.phone ?? null, suppressed: sup.some((s) => s.channel === "sms") },
  };
}
