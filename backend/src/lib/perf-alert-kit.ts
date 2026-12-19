// A39 PERF021/022/026 — shared mechanics for alert rules: save a rule, list rules, and fire one (cooldown, event row, notification to the role). Each alert feature (latency, error rate, resource exhaustion) has its own service that measures and calls fire().
import { prisma } from "./prisma.js";
import { activeUsersWithRole, audit, fail, notify } from "./a35-kit.js";
import { alertRuleProblem, shouldFire } from "./a39-perf-rules.js";
export const PERF_ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"];
export const PERF_READ = [...PERF_ADMINS, "AUDITOR", "PRINCIPAL", "QA_OFFICER"];
export type RuleInput = {
  name: string;
  route?: string;
  threshold: number;
  windowMinutes?: number;
  severity?: string;
  cooldownMinutes?: number;
  notifyRole?: string;
  enabled?: boolean;
};
export async function saveRule(kind: string, actor: { id: string; role: string }, r: RuleInput) {
  if (!PERF_ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const d = {
    name: r.name,
    kind,
    threshold: r.threshold,
    windowMinutes: r.windowMinutes ?? 15,
    severity: r.severity ?? "warning",
    cooldownMinutes: r.cooldownMinutes ?? 60,
  };
  const bad = alertRuleProblem(d);
  if (bad) return fail(400, bad);
  const existing = await prisma.perfAlertRule.findUnique({ where: { name: r.name.trim() } });
  if (existing && existing.kind !== kind)
    return fail(409, "A rule with that name exists for a different kind of alert.");
  const data = {
    kind,
    route: r.route ?? null,
    threshold: r.threshold,
    windowMinutes: d.windowMinutes,
    severity: d.severity,
    cooldownMinutes: d.cooldownMinutes,
    enabled: r.enabled ?? true,
    notifyRole: r.notifyRole ?? "ICT_ADMIN",
  };
  const row = await prisma.perfAlertRule.upsert({
    where: { name: r.name.trim() },
    create: { name: r.name.trim(), createdById: actor.id, ...data },
    update: data,
  });
  await audit(actor.id, "PERF_ALERT_RULE_SAVED", "PerfAlertRule", row.id, {
    kind,
    threshold: r.threshold,
  });
  return row;
}
export async function removeRule(kind: string, actor: { id: string; role: string }, id: string) {
  if (!PERF_ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.perfAlertRule.findUnique({ where: { id } });
  if (!r || r.kind !== kind) return fail(404, "No such rule.");
  await prisma.perfAlertRule.delete({ where: { id } });
  await audit(actor.id, "PERF_ALERT_RULE_SAVED", "PerfAlertRule", id, { removed: true });
  return { removed: true };
}
export const listRules = async (kind: string, actor: { role: string }) =>
  PERF_READ.includes(actor.role)
    ? prisma.perfAlertRule.findMany({ where: { kind }, orderBy: { name: "asc" }, take: 100 })
    : fail(403, "Not allowed.");
export const recentEvents = async (kind: string, actor: { role: string }, take = 50) =>
  PERF_READ.includes(actor.role)
    ? prisma.perfAlertEvent.findMany({
        where: { kind },
        orderBy: { firedAt: "desc" },
        take: Math.min(take, 200),
      })
    : fail(403, "Not allowed.");
export async function fire(
  rule: {
    id: string;
    kind: string;
    severity: string;
    notifyRole: string;
    cooldownMinutes: number;
    lastFiredAt: Date | null;
    enabled: boolean;
    name: string;
  },
  breached: boolean,
  measured: number,
  detail: string,
  now: Date,
) {
  if (!shouldFire(breached, rule, now)) return false;
  await prisma.perfAlertRule.update({ where: { id: rule.id }, data: { lastFiredAt: now } });
  await prisma.perfAlertEvent.create({
    data: {
      ruleId: rule.id,
      kind: rule.kind,
      severity: rule.severity,
      measured,
      detail,
      firedAt: now,
    },
  });
  for (const u of await activeUsersWithRole(rule.notifyRole, 5))
    await notify(u, `${rule.severity === "critical" ? "CRITICAL: " : ""}${rule.name}`, detail);
  return true;
}
export const rulesFor = (kind: string) =>
  prisma.perfAlertRule.findMany({ where: { kind, enabled: true }, take: 100 });
