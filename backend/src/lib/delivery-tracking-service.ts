// A35 COM023 — notification delivery tracking: where each message went (queued, deferred, sent, failed, bounced, suppressed) with attempts and the last error, for the person ("what was I sent"), for the sender, and as statistics for administrators.
import { prisma } from "./prisma.js";
import { deliveryStats } from "./a35-com-rules.js";
import { fail } from "./a35-kit.js";

type Actor = { id: string; role: string };
const ADMIN = ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "AUDITOR"];
export const myDeliveries = (userId: string, limit = 50) =>
  prisma.notificationDelivery.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: Math.min(200, limit),
    select: {
      id: true,
      channel: true,
      title: true,
      status: true,
      category: true,
      priority: true,
      sentAt: true,
      createdAt: true,
      lastError: true,
    },
  });
export async function deliveryStatus(id: string, actor: Actor) {
  const d = await prisma.notificationDelivery.findUnique({ where: { id } });
  if (!d) return fail(404, "Delivery not found.");
  if (d.userId !== actor.id && !ADMIN.includes(actor.role))
    fail(403, "You can't see this delivery.");
  return {
    id: d.id,
    channel: d.channel,
    status: d.status,
    attempts: d.attempts,
    lastError: d.lastError,
    nextAttemptAt: d.nextAttemptAt,
    sentAt: d.sentAt,
    priority: d.priority,
    category: d.category,
    title: d.title,
  };
}
export async function deliveryReport(
  actor: Actor,
  f: { status?: string; channel?: string; since?: Date; limit?: number },
) {
  if (!ADMIN.includes(actor.role)) fail(403, "You can't see delivery reports.");
  const where = {
    ...(f.status ? { status: f.status } : {}),
    ...(f.channel ? { channel: f.channel } : {}),
    createdAt: { gte: f.since ?? new Date(Date.now() - 7 * 86_400_000) },
  };
  const [rows, all] = await Promise.all([
    prisma.notificationDelivery.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: Math.min(500, f.limit ?? 100),
      select: {
        id: true,
        userId: true,
        channel: true,
        status: true,
        attempts: true,
        lastError: true,
        category: true,
        priority: true,
        createdAt: true,
      },
    }),
    prisma.notificationDelivery.findMany({
      where: { createdAt: where.createdAt },
      select: { status: true, channel: true },
      take: 50_000,
    }),
  ]);
  return { stats: deliveryStats(all), rows };
}
export async function notificationStatus(notificationId: string, actor: Actor) {
  const n = await prisma.notification.findUnique({
    where: { id: notificationId },
    select: { userId: true, readAt: true, sentAt: true },
  });
  if (!n) return fail(404, "Notification not found.");
  if (n.userId !== actor.id && !ADMIN.includes(actor.role))
    fail(403, "You can't see this notification.");
  return {
    sentAt: n.sentAt,
    read: !!n.readAt,
    readAt: n.readAt,
    deliveries: await prisma.notificationDelivery.findMany({
      where: { notificationId },
      select: { channel: true, status: true, attempts: true },
    }),
  };
}
