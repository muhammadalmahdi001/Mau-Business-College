// A45 AI087 — AI latency monitoring: response times are summarised per feature and model (median, 95th percentile, worst), compared with the warning and breach limits, and a breach is stored and sent to administrators.
import { prisma } from "./prisma.js";
import {
  latencyReport,
  DEFAULT_LATENCY,
  latencyLimitProblem,
  type LatencyLimits,
} from "./a45-ai-rules.js";
import {
  fail,
  audit,
  notify,
  mustViewAi,
  mustAdminAi,
  aiAdminIds,
  getPolicy,
  setPolicy,
  bounded,
  type Actor,
} from "./a45-ai-kit.js";

export const limits = () => getPolicy<LatencyLimits>("latency_limits", DEFAULT_LATENCY);
export async function setLimits(actor: Actor, l: LatencyLimits) {
  mustAdminAi(actor);
  const bad = latencyLimitProblem(l);
  if (bad) fail(400, bad);
  await setPolicy(actor, "latency_limits", l);
  await audit(actor.id, "ai.latency.limits", "A45AiPolicy", "latency_limits", l);
  return l;
}
export async function report(actor: Actor, windowMins = 60, now = new Date()) {
  mustViewAi(actor);
  const w = bounded(windowMins, 60, 5, 10_080);
  const rows = await prisma.a45AiCallLog.findMany({
    where: {
      createdAt: { gte: new Date(now.getTime() - w * 60_000) },
      outcome: "ok",
      cached: false,
    },
    select: { feature: true, modelId: true, latencyMs: true },
    take: 50_000,
  });
  return { windowMins: w, limits: await limits(), rows: latencyReport(rows, await limits()) };
}
export async function detect(windowMins = 60, now = new Date()) {
  const rows = await prisma.a45AiCallLog.findMany({
    where: {
      createdAt: { gte: new Date(now.getTime() - windowMins * 60_000) },
      outcome: "ok",
      cached: false,
    },
    select: { feature: true, modelId: true, latencyMs: true },
    take: 50_000,
  });
  const lim = await limits();
  const found = [];
  for (const r of latencyReport(rows, lim).filter((x) => x.level === "breach")) {
    const recent = await prisma.a45AiLatencyBreach.findFirst({
      where: {
        feature: r.feature,
        modelId: r.modelId,
        createdAt: { gte: new Date(now.getTime() - 3_600_000) },
      },
    });
    if (recent) continue;
    const b = await prisma.a45AiLatencyBreach.create({
      data: {
        feature: r.feature,
        modelId: r.modelId,
        p95Ms: r.p95,
        thresholdMs: lim.breachMs,
        windowMins,
        samples: r.samples,
      },
    });
    found.push(b);
    for (const id of await aiAdminIds())
      await notify(
        id,
        "AI is responding slowly",
        `${r.feature} (${r.modelId}): 95% of answers took under ${Math.round(r.p95 / 1000)}s, over the ${Math.round(lim.breachMs / 1000)}s limit.`,
      ).catch(() => undefined);
  }
  return found;
}
export async function breaches(actor: Actor, limit = 50) {
  mustViewAi(actor);
  return prisma.a45AiLatencyBreach.findMany({
    orderBy: { createdAt: "desc" },
    take: bounded(limit, 50, 1, 200),
  });
}
export async function detectNow(actor: Actor) {
  mustAdminAi(actor);
  return { breaches: await detect() };
}
