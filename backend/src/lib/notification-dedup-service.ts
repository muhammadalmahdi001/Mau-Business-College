// A35 COM025 — notification deduplication: the pipeline refuses the same message (same person, channel, category and reference) twice within a window (60 minutes, or longer for events like exam reminders); this service shows what would be treated as a duplicate and how many were dropped.
import { prisma } from "./prisma.js";
import { DEDUPE_WINDOW_MIN, contentRef, dedupeKeyOf, isDuplicate } from "./a35-com-rules.js";
import { fail } from "./a35-kit.js";

export async function wouldBeDuplicate(
  userId: string,
  channel: string,
  category: string,
  title: string,
  body: string,
  ref?: string,
  windowMin = DEDUPE_WINDOW_MIN,
) {
  const key = dedupeKeyOf(userId, channel, category, ref ?? contentRef(title, body));
  const prior = await prisma.notificationDelivery.findMany({
    where: {
      dedupeKey: key,
      status: { in: ["queued", "deferred", "sending", "sent"] },
      createdAt: { gte: new Date(Date.now() - windowMin * 60_000) },
    },
    select: { createdAt: true },
  });
  return {
    key,
    duplicate: isDuplicate(
      prior.map((p) => p.createdAt),
      new Date(),
      windowMin,
    ),
    windowMin,
  };
}
export async function duplicateReport(actor: { id: string; role: string }, days = 7) {
  if (!["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "AUDITOR", "PRINCIPAL"].includes(actor.role))
    fail(403, "You can't see this report.");
  const since = new Date(Date.now() - Math.min(90, Math.max(1, days)) * 86_400_000);
  const [dup, total] = await Promise.all([
    prisma.notificationDelivery.groupBy({
      by: ["category", "channel"],
      where: { lastError: "duplicate", createdAt: { gte: since } },
      _count: { _all: true },
    }),
    prisma.notificationDelivery.count({ where: { createdAt: { gte: since } } }),
  ]);
  const dropped = dup.reduce((s, d) => s + d._count._all, 0);
  return {
    days,
    total,
    duplicatesDropped: dropped,
    sharePct: total ? Math.round((dropped / total) * 1000) / 10 : 0,
    byCategory: dup
      .map((d) => ({ category: d.category, channel: d.channel, dropped: d._count._all }))
      .sort((a, b) => b.dropped - a.dropped),
  };
}
