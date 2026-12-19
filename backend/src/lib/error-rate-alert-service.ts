// A39 PERF022 — error-rate monitoring. Rules say "alert when the share of failing requests on this route (or overall) reaches N% over M minutes". evaluate() sums the APM minute roll-ups and fires through the shared alert kit; windows with fewer than 20 requests never alert, so a single failed call on a quiet route is not an incident. rates() shows the current picture.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { errorRatePct, rateBreached } from "./a39-perf-rules.js";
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
const KIND = "error_rate";
export const saveErrorRule = (actor: { id: string; role: string }, r: RuleInput) =>
  saveRule(KIND, actor, r);
export const removeErrorRule = (actor: { id: string; role: string }, id: string) =>
  removeRule(KIND, actor, id);
export const errorRules = (actor: { role: string }) => listRules(KIND, actor);
export const errorAlerts = (actor: { role: string }) => recentEvents(KIND, actor);
export async function ratesByRoute(windowMinutes: number, now = new Date()) {
  const rows = await prisma.perfRollup.findMany({
    where: { bucket: { gte: new Date(now.getTime() - windowMinutes * 60_000) } },
    take: 30_000,
  });
  const by = new Map<string, { count: number; errors: number }>();
  for (const r of rows) {
    const a = by.get(r.route) ?? { count: 0, errors: 0 };
    a.count += r.count;
    a.errors += r.errors;
    by.set(r.route, a);
  }
  const all = [...by.values()].reduce(
    (s, a) => ({ count: s.count + a.count, errors: s.errors + a.errors }),
    { count: 0, errors: 0 },
  );
  return {
    overall: { ...all, ratePct: errorRatePct(all.count, all.errors) },
    routes: [...by.entries()]
      .map(([route, a]) => ({
        route,
        requests: a.count,
        errors: a.errors,
        ratePct: errorRatePct(a.count, a.errors),
      }))
      .filter((r) => r.errors > 0)
      .sort((x, y) => y.ratePct - x.ratePct),
  };
}
export async function rates(actor: { role: string }, windowMinutes = 15) {
  if (!PERF_READ.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await ratesByRoute(Math.min(windowMinutes, 1440));
  return { overall: r.overall, routes: r.routes.slice(0, 20) };
}
export async function evaluate(now = new Date()) {
  const rules = await rulesFor(KIND);
  let fired = 0;
  for (const rule of rules) {
    const r = await ratesByRoute(rule.windowMinutes, now);
    const subject = rule.route
      ? (r.routes.find((x) => x.route === rule.route) ?? {
          route: rule.route,
          requests: 0,
          errors: 0,
          ratePct: 0,
        })
      : {
          route: "all routes",
          requests: r.overall.count,
          errors: r.overall.errors,
          ratePct: r.overall.ratePct,
        };
    if (
      await fire(
        rule,
        rateBreached(subject.requests, subject.errors, rule.threshold),
        subject.ratePct,
        `${subject.route}: ${subject.ratePct}% of ${subject.requests} requests failed over ${rule.windowMinutes} min (limit ${rule.threshold}%).`,
        now,
      )
    )
      fired++;
  }
  return { rules: rules.length, fired };
}
