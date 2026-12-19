// A44 DEV029 — API usage monitoring: an Express middleware counts calls, errors and slow calls per route and hour (ids folded into :id), saves them in batches, and reports the busiest, slowest and failing routes plus traffic and error spikes.
import { prisma } from "./prisma.js";
import { hourKey, routeKey, usageReport, usageAnomalies, type HourRow } from "./a44-dev-rules.js";
import { mustBeDev, bounded, type Actor } from "./a44-kit.js";

const SLOW_MS = Number(process.env.API_SLOW_MS ?? 1500);
const buf = new Map<string, HourRow>();
export function record(method: string, path: string, status: number, ms: number, at = new Date()) {
  const route = routeKey(path);
  const hour = hourKey(at);
  const k = `${method}|${route}|${hour}`;
  const r = buf.get(k) ?? { route, method, hour, calls: 0, errors: 0, slow: 0, totalMs: 0 };
  r.calls++;
  if (status >= 500) r.errors++;
  if (ms >= SLOW_MS) r.slow++;
  r.totalMs += Math.round(ms);
  buf.set(k, r);
}
export const middleware =
  () =>
  (
    req: { method: string; originalUrl?: string; url: string },
    res: { statusCode: number; on: (e: string, f: () => void) => void },
    next: () => void,
  ) => {
    const t = process.hrtime.bigint();
    res.on("finish", () => {
      if (!(req.originalUrl ?? req.url).startsWith("/api")) return;
      record(
        req.method,
        req.originalUrl ?? req.url,
        res.statusCode,
        Number(process.hrtime.bigint() - t) / 1e6,
      );
    });
    next();
  };
export const pending = () => buf.size;
/** Scheduled job (every minute): writes the counters to the database and clears the buffer. */
export async function flush() {
  const rows = [...buf.values()];
  buf.clear();
  for (const r of rows)
    await prisma.a44ApiHour
      .upsert({
        where: { route_method_hour: { route: r.route, method: r.method, hour: r.hour } },
        update: {
          calls: { increment: r.calls },
          errors: { increment: r.errors },
          slow: { increment: r.slow },
          totalMs: { increment: r.totalMs },
        },
        create: { ...r },
      })
      .catch(() => undefined);
  return { flushed: rows.length };
}
export async function report(actor: Actor, hours = 24) {
  mustBeDev(actor);
  await flush();
  const since = hourKey(new Date(Date.now() - bounded(hours, 24, 1, 720) * 3_600_000));
  const rows = await prisma.a44ApiHour.findMany({ where: { hour: { gte: since } }, take: 20_000 });
  return {
    hours: bounded(hours, 24, 1, 720),
    ...usageReport(rows),
    anomalies: usageAnomalies(rows, hourKey(new Date())),
  };
}
export async function prune(days = 60) {
  const cut = hourKey(new Date(Date.now() - days * 86_400_000));
  const r = await prisma.a44ApiHour.deleteMany({ where: { hour: { lt: cut } } });
  return { deleted: r.count };
}
