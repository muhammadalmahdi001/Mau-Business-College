// A44 MOB030 — mobile usage analytics with privacy safeguards: only counters are stored (day, event, platform, screen), never a user, device or IP; opt-out and Do-Not-Track are honoured; reports hide any cell with fewer than five events.
import { prisma } from "./prisma.js";
import {
  analyticsProblems,
  honoursOptOut,
  suppress,
  dayKey,
  funnel,
  K_ANON,
  ANALYTICS_EVENTS,
} from "./a44-mob-rules.js";
import { mustBeDev, bounded, type Actor } from "./a44-kit.js";

export async function track(
  event: string,
  platform: string,
  bucket = "all",
  headers: { dnt?: string | string[]; optOut?: boolean } = {},
  now = new Date(),
) {
  if (!honoursOptOut(headers)) return { recorded: false, reason: "opted out" };
  const p = analyticsProblems(event, platform, bucket);
  if (p.length) return { recorded: false, reason: p[0] };
  const day = dayKey(now);
  await prisma.a44MobileDay.upsert({
    where: { day_event_platform_bucket: { day, event, platform, bucket } },
    update: { count: { increment: 1 } },
    create: { day, event, platform, bucket, count: 1 },
  });
  return { recorded: true };
}
export async function report(actor: Actor, days = 14) {
  mustBeDev(actor);
  const since = dayKey(new Date(Date.now() - bounded(days, 14, 1, 180) * 86_400_000));
  const rows = await prisma.a44MobileDay.findMany({ where: { day: { gte: since } }, take: 20_000 });
  const agg = new Map<string, { event: string; platform: string; count: number }>();
  for (const r of rows) {
    const k = `${r.event}|${r.platform}`;
    const a = agg.get(k) ?? { event: r.event, platform: r.platform, count: 0 };
    a.count += r.count;
    agg.set(k, a);
  }
  const s = suppress([...agg.values()]);
  return {
    days: bounded(days, 14, 1, 180),
    minimumCell: K_ANON,
    rows: s.rows.sort((a, b) => b.count - a.count),
    hiddenCells: s.hiddenCells,
    hiddenEvents: s.hiddenEvents,
  };
}
export async function funnels(
  actor: Actor,
  steps: string[] = ["app_open", "lesson_open", "lesson_complete"],
  days = 14,
) {
  mustBeDev(actor);
  const since = dayKey(new Date(Date.now() - bounded(days, 14, 1, 180) * 86_400_000));
  const rows = await prisma.a44MobileDay.findMany({
    where: {
      day: { gte: since },
      event: { in: steps.filter((s) => (ANALYTICS_EVENTS as readonly string[]).includes(s)) },
    },
    take: 20_000,
  });
  const counts: Record<string, number> = {};
  for (const r of rows) counts[r.event] = (counts[r.event] ?? 0) + r.count;
  return funnel(counts, steps).map((f) =>
    f.count < K_ANON ? { ...f, count: 0, rate: 0, hidden: true } : f,
  );
}
export async function daily(actor: Actor, event: string, days = 14) {
  mustBeDev(actor);
  const since = dayKey(new Date(Date.now() - bounded(days, 14, 1, 180) * 86_400_000));
  const rows = await prisma.a44MobileDay.findMany({
    where: { day: { gte: since }, event },
    take: 5000,
  });
  const by = new Map<string, number>();
  for (const r of rows) by.set(r.day, (by.get(r.day) ?? 0) + r.count);
  return [...by.entries()]
    .sort()
    .map(([day, count]) => ({ day, count: count < K_ANON ? null : count }));
}
export async function prune(days = 400) {
  const r = await prisma.a44MobileDay.deleteMany({
    where: { day: { lt: dayKey(new Date(Date.now() - days * 86_400_000)) } },
  });
  return { deleted: r.count };
}
