// A40 UX023 — accessible notification presentation. Turns unread notifications into screen-reader announcements: urgent ones (deadlines, exams, security, maintenance) are "assertive", the rest "polite"; the spoken text is stripped of symbols and shortened. The LiveAnnouncer component polls this and writes into an aria-live region.
import { prisma } from "./prisma.js";
import { politenessOf, spokenText } from "./a40-ux-rules.js";
export async function announcements(userId: string, since?: Date) {
  const rows = await prisma.notification.findMany({
    where: { userId, readAt: null, ...(since ? { createdAt: { gt: since } } : {}) },
    orderBy: { createdAt: "desc" },
    take: 5,
  });
  return rows.map((n) => ({
    id: n.id,
    politeness: politenessOf(n),
    text: spokenText(n),
    at: n.createdAt,
  }));
}
