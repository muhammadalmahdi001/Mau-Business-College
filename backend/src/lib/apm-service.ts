// A38 LMS022 — application performance monitoring. Middleware counts every API request per route per minute (count, errors, total and max time, latency histogram) in memory and flushes
// to PerfRollup each minute. Admins read p50/p95 per route, the slowest routes and error rates. Rows older than 14 days are pruned on flush. Route keys use the matched pattern, so cardinality stays small.
import type { NextFunction, Request, Response } from "express";
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { BUCKETS, bucketIndex, percentile, routeKey, slow } from "./a38-lms-rules.js";
type Acc = { count: number; errors: number; totalMs: number; maxMs: number; hist: number[] };
let live = new Map<string, Acc>(),
  liveMinute = Math.floor(Date.now() / 60_000);
const sealed: { minute: number; map: Map<string, Acc> }[] = [];
const roll = (now: number) => {
  const m = Math.floor(now / 60_000);
  if (m !== liveMinute) {
    sealed.push({ minute: liveMinute, map: live });
    live = new Map();
    liveMinute = m;
  }
};
export function record(key: string, ms: number, status: number, now = Date.now()) {
  roll(now);
  const a = live.get(key) ?? {
    count: 0,
    errors: 0,
    totalMs: 0,
    maxMs: 0,
    hist: new Array(BUCKETS.length + 1).fill(0),
  };
  a.count++;
  if (status >= 500) a.errors++;
  a.totalMs += ms;
  a.maxMs = Math.max(a.maxMs, ms);
  a.hist[bucketIndex(ms)]++;
  live.set(key, a);
}
export function apmMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!req.path.startsWith("/api/") || req.path === "/api/health" || req.path === "/api/ready")
    return next();
  const t = process.hrtime.bigint();
  res.on("finish", () => {
    const ms = Number(process.hrtime.bigint() - t) / 1e6;
    const key = req.route
      ? `${req.method} ${req.baseUrl}${req.route.path === "/" ? "" : req.route.path}`
      : routeKey(req.method, req.path);
    record(key, ms, res.statusCode);
  });
  next();
}
export async function flush(now = Date.now()) {
  roll(now);
  const batches = sealed.splice(0);
  let rows = 0;
  for (const b of batches)
    for (const [route, a] of b.map) {
      await prisma.perfRollup
        .create({
          data: {
            bucket: new Date(b.minute * 60_000),
            route,
            count: a.count,
            errors: a.errors,
            totalMs: Math.round(a.totalMs),
            maxMs: Math.round(a.maxMs),
            histogram: a.hist as never,
          },
        })
        .catch(() => null);
      rows++;
    }
  await prisma.perfRollup
    .deleteMany({ where: { bucket: { lt: new Date(now - 14 * 86_400_000) } } })
    .catch(() => null);
  return rows;
}
export async function report(actor: { role: string }, minutes = 60) {
  if (!["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL"].includes(actor.role))
    return fail(403, "Not allowed.");
  await flush();
  const rows = await prisma.perfRollup.findMany({
    where: { bucket: { gte: new Date(Date.now() - Math.min(minutes, 20_160) * 60_000) } },
    take: 20_000,
  });
  const by = new Map<
    string,
    { count: number; errors: number; total: number; max: number; hist: number[] }
  >();
  for (const r of rows) {
    const a = by.get(r.route) ?? {
      count: 0,
      errors: 0,
      total: 0,
      max: 0,
      hist: new Array(BUCKETS.length + 1).fill(0),
    };
    a.count += r.count;
    a.errors += r.errors;
    a.total += r.totalMs;
    a.max = Math.max(a.max, r.maxMs);
    (r.histogram as number[]).forEach((n, i) => (a.hist[i] += n));
    by.set(r.route, a);
  }
  const routes = [...by.entries()]
    .map(([route, a]) => {
      const avg = Math.round(a.total / Math.max(1, a.count)),
        p95 = percentile(a.hist, 0.95);
      return {
        route,
        requests: a.count,
        errorRatePercent: Math.round((a.errors / Math.max(1, a.count)) * 1000) / 10,
        avgMs: avg,
        p50Ms: percentile(a.hist, 0.5),
        p95Ms: p95,
        maxMs: a.max,
        slow: slow(avg, p95),
      };
    })
    .sort((x, y) => y.p95Ms - x.p95Ms);
  return {
    windowMinutes: minutes,
    totalRequests: routes.reduce((s, r) => s + r.requests, 0),
    slowRoutes: routes.filter((r) => r.slow).slice(0, 20),
    busiest: [...routes].sort((a, b) => b.requests - a.requests).slice(0, 10),
    noisiest: routes
      .filter((r) => r.errorRatePercent > 0)
      .sort((a, b) => b.errorRatePercent - a.errorRatePercent)
      .slice(0, 10),
  };
}
let timer: NodeJS.Timeout | null = null;
export const startApmFlush = () => {
  if (timer) return;
  timer = setInterval(() => void flush().catch(() => undefined), 60_000);
  timer.unref();
};
