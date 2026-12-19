// A39 ADM016 — AI budget administration. A monthly budget (requests and characters) per AI feature, or for all AI use. status() measures the month so far from AiUsageLog and says ok / warn / over; check() is what an AI feature calls before it spends: it returns allowed=false once the budget is exhausted. Crossing the alert percentage notifies administrators once per month per budget.
import { prisma } from "./prisma.js";
import { activeUsersWithRole, audit, fail, notify } from "./a35-kit.js";
import { budgetProblem, budgetStatus, monthStart } from "./a39-adm-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"],
  READ = [...ADMINS, "AUDITOR", "PRINCIPAL"];
export async function set(
  actor: { id: string; role: string },
  b: {
    scope: string;
    monthlyRequests: number;
    monthlyChars?: number;
    alertPct?: number;
    enabled?: boolean;
  },
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const d = {
    monthlyRequests: b.monthlyRequests,
    monthlyChars: b.monthlyChars ?? 0,
    alertPct: b.alertPct ?? 80,
  };
  const bad = budgetProblem(d);
  if (bad) return fail(400, bad);
  if (b.scope.trim().length < 2) return fail(400, 'Name the feature, or use "all".');
  const row = await prisma.aiBudget.upsert({
    where: { scope: b.scope.trim() },
    create: { scope: b.scope.trim(), ...d, enabled: b.enabled ?? true, updatedById: actor.id },
    update: { ...d, enabled: b.enabled ?? true, updatedById: actor.id, updatedAt: new Date() },
  });
  await audit(actor.id, "AI_BUDGET_SET", "AiBudget", row.id, { scope: row.scope, ...d });
  return row;
}
async function used(scope: string, now: Date) {
  const where = {
    createdAt: { gte: monthStart(now) },
    ...(scope === "all" ? {} : { feature: scope }),
  };
  const [n, agg] = await Promise.all([
    prisma.aiUsageLog.count({ where }),
    prisma.aiUsageLog.aggregate({ where, _sum: { promptChars: true, responseChars: true } }),
  ]);
  return { requests: n, chars: (agg._sum.promptChars ?? 0) + (agg._sum.responseChars ?? 0) };
}
export async function status(actor: { role: string }, now = new Date()) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.aiBudget.findMany({ orderBy: { scope: "asc" }, take: 100 });
  return Promise.all(
    rows.map(async (b) => {
      const u = await used(b.scope, now);
      return {
        scope: b.scope,
        enabled: b.enabled,
        monthlyRequests: b.monthlyRequests,
        monthlyChars: b.monthlyChars,
        alertPct: b.alertPct,
        used: u,
        ...budgetStatus(u, b),
      };
    }),
  );
}
/** Called by an AI feature before it spends. No budget set means allowed. */
export async function check(feature: string, now = new Date()) {
  const rows = await prisma.aiBudget
    .findMany({ where: { enabled: true, scope: { in: ["all", feature] } }, take: 5 })
    .catch(() => []);
  let allowed = true;
  const reasons: string[] = [];
  for (const b of rows) {
    const u = await used(b.scope, now),
      s = budgetStatus(u, b);
    if (s.level === "over") {
      allowed = false;
      reasons.push(`The ${b.scope} AI budget for this month is used up.`);
    }
    if (s.level !== "ok") {
      const month = now.toISOString().slice(0, 7);
      if (b.lastAlertMonth !== month) {
        await prisma.aiBudget.update({ where: { id: b.id }, data: { lastAlertMonth: month } });
        for (const id of await activeUsersWithRole("ICT_ADMIN", 5))
          await notify(
            id,
            "AI budget alert",
            `The ${b.scope} budget is at ${Math.max(s.requestsPct, s.charsPct)}% for ${month}.`,
          );
      }
    }
  }
  return { allowed, reasons };
}
export async function remove(actor: { id: string; role: string }, scope: string) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.aiBudget.deleteMany({ where: { scope } });
  if (!r.count) return fail(404, "No such budget.");
  await audit(actor.id, "AI_BUDGET_SET", "AiBudget", scope, { removed: true });
  return { removed: true };
}
