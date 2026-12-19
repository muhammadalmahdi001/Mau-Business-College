// A35 COM029 — quiet-hour preferences: each person sets the hours (and time zone) when email, SMS and push should wait; held messages are released by the retry sweep when quiet hours end. Urgent messages ignore quiet hours (never consent); in-app notices are never held.
import { prisma } from "./prisma.js";
import {
  DEFAULT_QUIET,
  inQuietHours,
  quietEnd,
  quietProblem,
  type Quiet,
} from "./a35-com-rules.js";
import { audit, fail } from "./a35-kit.js";

const toQuiet = (
  r: { enabled: boolean; startHour: number; endHour: number; utcOffsetMinutes: number } | null,
): Quiet =>
  r
    ? {
        enabled: r.enabled,
        startHour: r.startHour,
        endHour: r.endHour,
        utcOffsetMinutes: r.utcOffsetMinutes,
      }
    : DEFAULT_QUIET;
export async function getQuietHours(userId: string, now = new Date()) {
  const q = toQuiet(await prisma.userQuietHours.findUnique({ where: { userId } }));
  const quietNow = inQuietHours(now, q);
  return {
    ...q,
    isDefault: !(await prisma.userQuietHours.count({ where: { userId } })),
    quietNow,
    resumesAt: quietNow ? quietEnd(now, q) : null,
  };
}
export async function setQuietHours(userId: string, q: Quiet) {
  const bad = quietProblem(q);
  if (bad) fail(400, bad);
  const row = await prisma.userQuietHours.upsert({
    where: { userId },
    create: { userId, ...q },
    update: { ...q, updatedAt: new Date() },
  });
  await audit(userId, "COMM_QUIET_HOURS_SET", "UserQuietHours", row.id, { ...q });
  return getQuietHours(userId);
}
export async function resetQuietHours(userId: string) {
  await prisma.userQuietHours.deleteMany({ where: { userId } });
  return getQuietHours(userId);
}
/** What would happen to a message sent at a given time: shown to senders so urgent use is a conscious choice. */
export async function whatIfSentAt(userId: string, at: Date) {
  const q = toQuiet(await prisma.userQuietHours.findUnique({ where: { userId } }));
  const quiet = inQuietHours(at, q);
  return {
    at,
    quiet,
    normalMessage: quiet ? `held until ${quietEnd(at, q).toISOString()}` : "sent now",
    urgentMessage: "sent now",
  };
}
export const heldCount = (userId: string) =>
  prisma.notificationDelivery.count({ where: { userId, status: "deferred" } });
