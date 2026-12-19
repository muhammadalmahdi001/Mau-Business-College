// A35 COM024 — failed-notification retries: a sweep every five minutes retries failed deliveries with exponential backoff (5 min doubling, capped at 6 h, five attempts) and sends deferred (quiet-hours) ones when their time comes; a message that never succeeds becomes a "dead letter" an administrator can see and retry by hand. A bounce is never retried.
import { prisma } from "./prisma.js";
import { MAX_ATTEMPTS, retryDue } from "./a35-com-rules.js";
import { attempt } from "./delivery-core.js";
import { audit, fail } from "./a35-kit.js";

type Actor = { id: string; role: string };
export async function sweepRetries(now = new Date()) {
  const failed = await prisma.notificationDelivery.findMany({
    where: { status: "failed", nextAttemptAt: { lte: now }, attempts: { lt: MAX_ATTEMPTS } },
    orderBy: { nextAttemptAt: "asc" },
    take: 200,
  });
  const deferred = await prisma.notificationDelivery.findMany({
    where: { status: "deferred", nextAttemptAt: { lte: now } },
    take: 500,
  });
  let retried = 0,
    recovered = 0,
    released = 0;
  for (const d of failed) {
    if (!retryDue(d, now)) continue;
    const r = await attempt(d.id, now);
    retried++;
    if (r.status === "sent") recovered++;
  }
  for (const d of deferred) {
    const r = await attempt(d.id, now);
    if (r.status === "sent") released++;
  }
  return { retried, recovered, releasedFromQuietHours: released };
}
export async function retryNow(deliveryId: string, actor: Actor) {
  if (!["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR"].includes(actor.role))
    fail(403, "You can't retry deliveries.");
  const d = await prisma.notificationDelivery.findUnique({ where: { id: deliveryId } });
  if (!d) return fail(404, "Delivery not found.");
  if (d.status === "bounced")
    fail(409, "That address bounced; fix the address instead of retrying.");
  if (!["failed", "dead"].includes(d.status)) fail(409, `A ${d.status} delivery can't be retried.`);
  await prisma.notificationDelivery.update({
    where: { id: d.id },
    data: { status: "failed", attempts: Math.min(d.attempts, MAX_ATTEMPTS - 1) },
  });
  const r = await attempt(d.id);
  await audit(actor.id, "COMM_DELIVERY_RETRIED", "NotificationDelivery", d.id, {
    result: r.status,
  });
  return r;
}
export async function deadLetters(actor: Actor, limit = 100) {
  if (!["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "AUDITOR"].includes(actor.role))
    fail(403, "You can't see failed deliveries.");
  return prisma.notificationDelivery.findMany({
    where: { status: "dead" },
    orderBy: { updatedAt: "desc" },
    take: Math.min(300, limit),
    select: {
      id: true,
      channel: true,
      address: true,
      title: true,
      attempts: true,
      lastError: true,
      updatedAt: true,
    },
  });
}
let timer: NodeJS.Timeout | null = null;
export function startRetrySweep(): boolean {
  if (timer || process.env.NOTIFICATION_RETRY_SWEEP_ENABLED === "false") return false;
  timer = setInterval(
    () => void sweepRetries().catch((e) => console.error("[notification-retry]", e)),
    5 * 60_000,
  );
  timer.unref?.();
  return true;
}
export function stopRetrySweep() {
  if (timer) clearInterval(timer);
  timer = null;
}
