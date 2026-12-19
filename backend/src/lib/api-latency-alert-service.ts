// A39 PERF021 — API latency monitoring. Rules say "alert when the p95 of this route (or the worst route) exceeds N ms over the last M minutes". evaluate() reads the minute roll-ups the APM keeps, computes p95 per route over the window, and fires each rule through the shared alert kit (cooldown, event row, notification). current() shows the same numbers without alerting.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { BUCKETS, percentile } from "./a38-lms-rules.js";
import {
  PERF_READ,
  fire,
  listRules,
  recentEvents,
  removeRule,
  rulesFor,
  saveRule,
  type RuleInput,
} from "./perf-alert-kit.js";
const KIND = "latency_p95",
  MIN_REQUESTS = 20;
export const saveLatencyRule = (actor: { id: string; role: string }, r: RuleInput) =>
  saveRule(KIND, actor, r);
export const removeLatencyRule = (actor: { id: string; role: string }, id: string) =>
  removeRule(KIND, actor, id);
export const latencyRules = (actor: { role: string }) => listRules(KIND, actor);
export const latencyAlerts = (actor: { role: string }) => recentEvents(KIND, actor);
export async function p95ByRoute(windowMinutes: number, now = new Date()) {
  const rows = await prisma.perfRollup.findMany({
    where: { bucket: { gte: new Date(now.getTime() - windowMinutes * 60_000) } },
    take: 30_000,
  });
  const by = new Map<string, { count: number; hist: number[] }>();
  for (const r of rows) {
    const a = by.get(r.route) ?? { count: 0, hist: new Array(BUCKETS.length + 1).fill(0) };
    a.count += r.count;
    (r.histogram as number[]).forEach((n, i) => (a.hist[i] += n));
    by.set(r.route, a);
  }
  return [...by.entries()]
    .filter(([, a]) => a.count >= MIN_REQUESTS)
    .map(([route, a]) => ({ route, requests: a.count, p95Ms: percentile(a.hist, 0.95) }))
    .sort((x, y) => y.p95Ms - x.p95Ms);
}
export async function current(actor: { role: string }, windowMinutes = 15) {
  if (!PERF_READ.includes(actor.role)) return fail(403, "Not allowed.");
  return (await p95ByRoute(Math.min(windowMinutes, 1440))).slice(0, 20);
}
export async function evaluate(now = new Date()) {
  const rules = await rulesFor(KIND);
  let fired = 0;
  for (const rule of rules) {
    const rows = await p95ByRoute(rule.windowMinutes, now),
      hit = rule.route ? rows.find((r) => r.route === rule.route) : rows[0];
    if (!hit) continue;
    if (
      await fire(
        rule,
        hit.p95Ms >= rule.threshold,
        hit.p95Ms,
        `${hit.route}: p95 ${hit.p95Ms} ms over ${rule.windowMinutes} min (limit ${rule.threshold} ms, ${hit.requests} requests).`,
        now,
      )
    )
      fired++;
  }
  return { rules: rules.length, fired };
}
