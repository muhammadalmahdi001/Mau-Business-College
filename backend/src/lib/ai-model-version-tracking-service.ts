// A45 AI081 — AI model version tracking: each provider and model id the gateway uses is recorded with when it was first and last seen and which model it replaced, so a change in answers can be tied to a change of model.
import { prisma } from "./prisma.js";
import { versionChange, versionTimeline, modelIdProblem } from "./a45-ai-rules.js";
import { fail, audit, mustViewAi, mustAdminAi, type Actor } from "./a45-ai-kit.js";

/** Called after every successful provider call. */
export async function observe(provider: string, modelId: string, now = new Date()) {
  try {
    if (modelIdProblem(modelId)) return null;
    const hit = await prisma.a45AiModelVersion.findUnique({
      where: { provider_modelId: { provider, modelId } },
    });
    if (hit) {
      await prisma.a45AiModelVersion.update({
        where: { id: hit.id },
        data: { lastSeenAt: now, calls: { increment: 1 } },
      });
      return { changed: false };
    }
    const last = await prisma.a45AiModelVersion.findFirst({
      where: { provider },
      orderBy: { lastSeenAt: "desc" },
    });
    const c = versionChange(last?.modelId ?? null, modelId);
    await prisma.a45AiModelVersion.create({
      data: {
        provider,
        modelId,
        firstSeenAt: now,
        lastSeenAt: now,
        calls: 1,
        previousModelId: c.from,
      },
    });
    return c;
  } catch {
    return null;
  }
}
export async function timeline(actor: Actor) {
  mustViewAi(actor);
  const rows = await prisma.a45AiModelVersion.findMany({ take: 500 });
  return versionTimeline(
    rows.map((r) => ({
      provider: r.provider,
      modelId: r.modelId,
      firstSeenAt: r.firstSeenAt,
      lastSeenAt: r.lastSeenAt,
      calls: r.calls,
      previousModelId: r.previousModelId,
    })),
  );
}
export async function current(actor: Actor) {
  mustViewAi(actor);
  const rows = await prisma.a45AiModelVersion.findMany({
    orderBy: { lastSeenAt: "desc" },
    take: 20,
  });
  const byProvider = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!byProvider.has(r.provider)) byProvider.set(r.provider, r);
  return [...byProvider.values()].map((r) => ({
    provider: r.provider,
    modelId: r.modelId,
    since: r.firstSeenAt,
    calls: r.calls,
  }));
}
export async function annotate(actor: Actor, provider: string, modelId: string, notes: string) {
  mustAdminAi(actor);
  if (notes.length > 500) fail(400, "Notes are limited to 500 characters.");
  const r = await prisma.a45AiModelVersion.updateMany({
    where: { provider, modelId },
    data: { notes },
  });
  if (!r.count) return fail(404, "That model has not been used yet.");
  await audit(actor.id, "ai.model.annotate", "A45AiModelVersion", `${provider}/${modelId}`, {});
  return { updated: true };
}
/** Which answers came from which version: call counts by model for a date range. */
export async function usageByVersion(actor: Actor, days = 30, now = new Date()) {
  mustViewAi(actor);
  const rows = await prisma.a45AiCallLog.groupBy({
    by: ["provider", "modelId"],
    where: { createdAt: { gte: new Date(now.getTime() - days * 86_400_000) }, outcome: "ok" },
    _count: { _all: true },
    _avg: { latencyMs: true },
  });
  return rows.map((r) => ({
    provider: r.provider,
    modelId: r.modelId,
    calls: r._count._all,
    avgLatencyMs: Math.round(r._avg.latencyMs ?? 0),
  }));
}
