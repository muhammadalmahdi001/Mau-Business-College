// A41 GAM018 — achievement notifications. One delivery point for level-ups, challenges, milestones and goals: honours the learner's choice (muted, or all game features hidden), their notification settings (in-app off, or the "academic" category muted) and a limit of 5 achievement notifications a day, with the existing duplicate guard. Returns why a notification was not sent.
import { prisma } from "./prisma.js";
import { MAX_NOTES_PER_DAY } from "./a41-gam-rules.js";
import { notifyAchievement } from "./achievement-notification-service.js";
export async function deliver(
  student: { id: string; userId: string },
  title: string,
  body: string,
  now = new Date(),
) {
  const [pref, np] = await Promise.all([
    prisma.gamificationPreference.findUnique({ where: { studentId: student.id } }),
    prisma.notificationPreference.findUnique({ where: { userId: student.userId } }),
  ]);
  if (pref?.hideAll || pref?.muteCelebrations) return { sent: false, why: "muted_by_learner" };
  if (np && (!np.inApp || np.mutedCategories.includes("academic")))
    return { sent: false, why: "notifications_off" };
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())),
    today = await prisma.notification.count({
      where: {
        userId: student.userId,
        title: { startsWith: "Achievement:" },
        createdAt: { gte: start },
      },
    });
  if (today >= MAX_NOTES_PER_DAY) return { sent: false, why: "daily_limit" };
  const ok = await notifyAchievement(student.userId, title, body);
  return { sent: ok, why: ok ? null : "duplicate" };
}
export async function mine(userId: string, now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())),
    [items, today] = await Promise.all([
      prisma.notification.findMany({
        where: { userId, title: { startsWith: "Achievement:" } },
        orderBy: { createdAt: "desc" },
        take: 30,
        select: { id: true, title: true, body: true, createdAt: true, readAt: true },
      }),
      prisma.notification.count({
        where: { userId, title: { startsWith: "Achievement:" }, createdAt: { gte: start } },
      }),
    ]);
  return { sentToday: today, dailyLimit: MAX_NOTES_PER_DAY, items };
}
