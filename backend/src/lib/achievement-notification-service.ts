// A32 CER021 — one place that tells students about achievements (certificate issued/withdrawn, badge earned), with a duplicate guard.
import { prisma } from "./prisma.js";

export async function notifyAchievement(
  studentUserId: string,
  title: string,
  body: string,
): Promise<boolean> {
  try {
    const dup = await prisma.notification.findFirst({
      where: {
        userId: studentUserId,
        title: title.slice(0, 120),
        createdAt: { gte: new Date(Date.now() - 3_600_000) },
      },
      select: { id: true },
    });
    if (dup) return false;
    await prisma.notification.create({
      data: {
        userId: studentUserId,
        channel: "in_app",
        title: title.slice(0, 120),
        body,
        sentAt: new Date(),
      },
    });
    return true;
  } catch (err) {
    console.error("Achievement notification failed", err);
    return false;
  }
}
