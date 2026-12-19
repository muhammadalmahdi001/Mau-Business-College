// A39 PERF023 — availability monitoring. probeAll() checks each target (this API's own /api/health plus any addresses in the setting perf.probeTargets, e.g. the web front end and the library) and stores a result row; uptime() gives the percentage and the outages (two or more failures in a row) over a window; evaluate() fires "availability" alert rules when uptime falls under their threshold. Rows older than 90 days are pruned.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { outages, probeTargetProblem, uptimePct } from "./a39-perf-rules.js";
import { probeUrl } from "./a39-runtime-probes.js";
import { PERF_ADMINS, PERF_READ, fire, rulesFor } from "./perf-alert-kit.js";
export async function targets(): Promise<string[]> {
  const own = `http://127.0.0.1:${process.env.PORT ?? 4000}/api/health`;
  const row = await prisma.systemSetting
    .findUnique({ where: { key: "perf.probeTargets" } })
    .catch(() => null);
  const extra = Array.isArray(row?.value)
    ? (row!.value as unknown[]).filter(
        (t): t is string => typeof t === "string" && !probeTargetProblem(t),
      )
    : [];
  return [own, ...extra].slice(0, 10);
}
export async function setTargets(actor: { id: string; role: string }, urls: string[]) {
  if (!PERF_ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  if (urls.length > 9) return fail(400, "At most 9 extra addresses.");
  for (const u of urls) {
    const bad = probeTargetProblem(u);
    if (bad) return fail(400, `${u}: ${bad}`);
  }
  await prisma.systemSetting.upsert({
    where: { key: "perf.probeTargets" },
    create: { key: "perf.probeTargets", value: urls as never, updatedById: actor.id },
    update: { value: urls as never, updatedById: actor.id },
  });
  await audit(actor.id, "PERF_PROBE_TARGETS_SET", "SystemSetting", "perf.probeTargets", {
    count: urls.length,
  });
  return { targets: await targets() };
}
export async function probeAll(now = new Date()) {
  const out = [];
  for (const t of await targets()) {
    const r = await probeUrl(t);
    await prisma.availabilityProbe.create({
      data: {
        target: t,
        ok: r.ok,
        statusCode: r.statusCode,
        latencyMs: r.latencyMs,
        error: r.error,
        checkedAt: now,
      },
    });
    out.push({ target: t, ...r });
  }
  await prisma.availabilityProbe
    .deleteMany({ where: { checkedAt: { lt: new Date(now.getTime() - 90 * 86_400_000) } } })
    .catch(() => undefined);
  return out;
}
export async function uptime(actor: { role: string } | null, hours = 24, now = new Date()) {
  if (actor && !PERF_READ.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.availabilityProbe.findMany({
    where: { checkedAt: { gte: new Date(now.getTime() - Math.min(hours, 2160) * 3_600_000) } },
    orderBy: { checkedAt: "asc" },
    take: 20_000,
  });
  const by = new Map<string, typeof rows>();
  for (const r of rows) by.set(r.target, [...(by.get(r.target) ?? []), r]);
  return [...by.entries()].map(([target, rs]) => ({
    target,
    checks: rs.length,
    uptimePct: uptimePct(rs.map((r) => ({ ok: r.ok, at: r.checkedAt, latencyMs: r.latencyMs }))),
    outages: outages(rs.map((r) => ({ ok: r.ok, at: r.checkedAt, latencyMs: r.latencyMs }))),
    avgLatencyMs: Math.round(rs.reduce((n, r) => n + r.latencyMs, 0) / rs.length),
  }));
}
export async function evaluate(now = new Date()) {
  const rules = await rulesFor("availability");
  let fired = 0;
  const all = (await uptime(null, 24, now)) as { target: string; uptimePct: number | null }[];
  for (const rule of rules) {
    const subject = rule.route ? all.filter((a) => a.target === rule.route) : all;
    for (const s of subject)
      if (
        s.uptimePct !== null &&
        (await fire(
          rule,
          s.uptimePct < rule.threshold,
          s.uptimePct,
          `${s.target}: uptime ${s.uptimePct}% over 24 h (limit ${rule.threshold}%).`,
          now,
        ))
      )
        fired++;
  }
  return { rules: rules.length, fired };
}
