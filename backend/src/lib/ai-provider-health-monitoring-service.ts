// A45 AI085 — AI provider health monitoring: success, failure rate and 95th-percentile latency per provider over the last window are turned into healthy / degraded / failing, stored as a snapshot, and administrators are told when a provider turns failing.
import { prisma } from "./prisma.js";
import { healthOf, percentile } from "./a45-ai-rules.js";
import { dependencySnapshot } from "./dependency-health.js";
import { audit, notify, mustViewAi, aiAdminIds, bounded, type Actor } from "./a45-ai-kit.js";

export async function measure(windowMins = 15, now = new Date()) {
  const rows = await prisma.a45AiCallLog.findMany({
    where: {
      createdAt: { gte: new Date(now.getTime() - windowMins * 60_000) },
      outcome: { in: ["ok", "provider_error", "overloaded"] },
      cached: false,
    },
    select: { provider: true, outcome: true, latencyMs: true },
    take: 20_000,
  });
  const providers = [...new Set(rows.map((r) => r.provider))];
  const circuits = new Map(dependencySnapshot().map((d) => [d.name, d.circuit]));
  return providers.map((p) => {
    const rs = rows.filter((r) => r.provider === p);
    const failures = rs.filter((r) => r.outcome !== "ok").length;
    const p95 = percentile(
      rs.map((r) => r.latencyMs),
      95,
    );
    const h = healthOf({ calls: rs.length, failures, p95Ms: p95 });
    return {
      provider: p,
      level: h.level,
      calls: rs.length,
      failures,
      errorRate: rs.length ? Number((failures / rs.length).toFixed(3)) : 0,
      p95Ms: p95,
      circuit: circuits.get(`ai:${p}`) ?? null,
      reason: h.reasons.join("; "),
    };
  });
}
/** Takes a snapshot and alerts on a change into failing. Meant for the sweep; also callable by staff. */
export async function snapshot(now = new Date()) {
  const rows = await measure(15, now);
  const out = [];
  for (const r of rows) {
    const prev = await prisma.a45AiProviderHealth.findFirst({
      where: { provider: r.provider },
      orderBy: { createdAt: "desc" },
    });
    const saved = await prisma.a45AiProviderHealth.create({
      data: {
        provider: r.provider,
        level: r.level,
        calls: r.calls,
        failures: r.failures,
        errorRate: r.errorRate,
        p95Ms: r.p95Ms,
        circuit: r.circuit,
        createdAt: now,
      },
    });
    out.push(saved);
    if (r.level === "failing" && prev?.level !== "failing")
      for (const id of await aiAdminIds())
        await notify(
          id,
          "AI provider failing",
          `${r.provider}: ${r.reason}. Calls are moving to the next approved provider if there is one.`,
        ).catch(() => undefined);
  }
  return out;
}
export async function snapshotNow(actor: Actor) {
  mustViewAi(actor);
  const s = await snapshot();
  await audit(actor.id, "ai.health.snapshot", "A45AiProviderHealth", "now", {
    providers: s.length,
  });
  return s;
}
export async function current(actor: Actor) {
  mustViewAi(actor);
  return {
    live: await measure(),
    recent: await prisma.a45AiProviderHealth.findMany({ orderBy: { createdAt: "desc" }, take: 20 }),
  };
}
export async function history(actor: Actor, provider: string, hours = 24, now = new Date()) {
  mustViewAi(actor);
  return prisma.a45AiProviderHealth.findMany({
    where: {
      provider,
      createdAt: { gte: new Date(now.getTime() - bounded(hours, 24, 1, 720) * 3_600_000) },
    },
    orderBy: { createdAt: "asc" },
    take: 2000,
  });
}
