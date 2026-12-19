// A45 INTG043 — integration failure alerts: every outbound integration reports success or failure here; consecutive failures are counted per integration, and when a rule's threshold is reached the configured roles are notified once (then again only after the cool-down), with a recovery notice when it works again.
import { prisma } from "./prisma.js";
import { alertDecision, alertRuleProblems, trimError, type AlertRule } from "./a45-intg-rules.js";
import {
  fail,
  audit,
  notify,
  bounded,
  activeUsersWithRole,
  mustAdminIntg,
  mustViewIntg,
  type Actor,
} from "./a45-intg-kit.js";

const DEFAULT: AlertRule & { notifyRoles: string[] } = {
  threshold: 3,
  cooldownMin: 60,
  enabled: true,
  notifyRoles: ["ICT_ADMIN", "SUPER_ADMIN"],
};
const ruleOf = async (key: string) => {
  const r = await prisma.a45IntgAlertRule
    .findFirst({ where: { integrationKey: key } })
    .catch(() => null);
  return r
    ? {
        threshold: r.threshold,
        cooldownMin: r.cooldownMin,
        enabled: r.enabled,
        notifyRoles: r.notifyRoles as string[],
      }
    : DEFAULT;
};
const people = async (roles: string[]) => [
  ...new Set(
    (
      await Promise.all(roles.map((r) => activeUsersWithRole(r).catch(() => [] as string[])))
    ).flat(),
  ),
];
export async function setRule(
  actor: Actor,
  key: string,
  i: { threshold: number; cooldownMin: number; notifyRoles: string[]; enabled?: boolean },
) {
  mustAdminIntg(actor);
  const p = alertRuleProblems(i);
  if (p.length) fail(400, p[0]);
  const hit = await prisma.a45IntgAlertRule.findFirst({ where: { integrationKey: key } });
  const data = {
    threshold: i.threshold,
    cooldownMin: i.cooldownMin,
    notifyRoles: i.notifyRoles as never,
    enabled: i.enabled ?? true,
    updatedById: actor.id,
    updatedAt: new Date(),
  };
  const row = hit
    ? await prisma.a45IntgAlertRule.update({ where: { id: hit.id }, data })
    : await prisma.a45IntgAlertRule.create({ data: { integrationKey: key, ...data } });
  await audit(actor.id, "intg.alert.rule", "A45IntgAlertRule", row.id, { key });
  return row;
}
/** Called by every integration after each attempt. Never throws. */
export async function reportOutcome(key: string, ok: boolean, error?: unknown, now = new Date()) {
  try {
    const st = await prisma.a45IntgFailureState.findFirst({ where: { integrationKey: key } });
    if (ok) {
      if (st && st.consecutive > 0) {
        const wasOpen = !!st.openSince;
        await prisma.a45IntgFailureState.update({
          where: { id: st.id },
          data: { consecutive: 0, openSince: null, resolvedAt: now },
        });
        if (wasOpen) {
          const to = await people((await ruleOf(key)).notifyRoles);
          await Promise.all(
            to.map((u) =>
              notify(u, `Integration recovered: ${key}`, "It is working again.").catch(
                () => undefined,
              ),
            ),
          );
          await prisma.a45IntgAlertLog.create({
            data: {
              integrationKey: key,
              kind: "recovered",
              message: "Working again.",
              recipients: to.length,
            },
          });
        }
      }
      return { alerted: false };
    }
    const next = {
      consecutive: (st?.consecutive ?? 0) + 1,
      lastError: trimError(error ?? "failed"),
      lastFailureAt: now,
      openSince: st?.openSince ?? null,
    };
    const rule = await ruleOf(key);
    const d = alertDecision(
      {
        consecutive: next.consecutive,
        lastAlertAt: st?.lastAlertAt ?? null,
        openSince: st?.openSince ?? null,
      },
      rule,
      now,
    );
    const data = {
      ...next,
      openSince: d.alert ? (st?.openSince ?? now) : next.openSince,
      lastAlertAt: d.alert ? now : (st?.lastAlertAt ?? null),
    };
    if (st) await prisma.a45IntgFailureState.update({ where: { id: st.id }, data });
    else await prisma.a45IntgFailureState.create({ data: { integrationKey: key, ...data } });
    if (d.alert) {
      const to = await people(rule.notifyRoles);
      const msg = `${next.consecutive} failures in a row. Last error: ${next.lastError}`;
      await Promise.all(
        to.map((u) => notify(u, `Integration failing: ${key}`, msg).catch(() => undefined)),
      );
      await prisma.a45IntgAlertLog.create({
        data: { integrationKey: key, kind: "failing", message: msg, recipients: to.length },
      });
    }
    return { alerted: d.alert };
  } catch {
    return { alerted: false };
  }
}
export async function status(actor: Actor) {
  mustViewIntg(actor);
  const rows = await prisma.a45IntgFailureState.findMany({
    orderBy: { integrationKey: "asc" },
    take: 200,
  });
  return rows.map((r) => ({
    key: r.integrationKey,
    consecutiveFailures: r.consecutive,
    lastError: r.lastError,
    lastFailureAt: r.lastFailureAt,
    openSince: r.openSince,
    state: r.openSince ? "alerting" : r.consecutive > 0 ? "degraded" : "healthy",
  }));
}
export async function rules(actor: Actor) {
  mustViewIntg(actor);
  return { default: DEFAULT, rules: await prisma.a45IntgAlertRule.findMany({ take: 200 }) };
}
export async function history(actor: Actor, key?: string, limit = 50) {
  mustViewIntg(actor);
  return prisma.a45IntgAlertLog.findMany({
    where: key ? { integrationKey: key } : undefined,
    orderBy: { createdAt: "desc" },
    take: bounded(limit, 50, 1, 200),
  });
}
export async function resolve(actor: Actor, key: string) {
  mustAdminIntg(actor);
  const st = await prisma.a45IntgFailureState.findFirst({ where: { integrationKey: key } });
  if (!st) return fail(404, "Nothing recorded for that integration.");
  await prisma.a45IntgFailureState.update({
    where: { id: st.id },
    data: { consecutive: 0, openSince: null, resolvedAt: new Date() },
  });
  await audit(actor.id, "intg.alert.resolve", "A45IntgFailureState", st.id, { key });
  return { resolved: true };
}
