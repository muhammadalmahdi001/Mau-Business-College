// A45 AI072 — AI response caching where safe: a single-turn, non-personal request on the allow-list is answered from a stored copy for a limited time; anything with personal data, personal context or during an assessment is never cached.
import { prisma } from "./prisma.js";
import {
  cacheDecision,
  cacheKeyOf,
  cacheTtlSeconds,
  storableResponse,
  containsSensitive,
  DEFAULT_CACHE_FEATURES,
} from "./a45-ai-rules.js";
import {
  fail,
  audit,
  mustAdminAi,
  mustViewAi,
  getPolicy,
  setPolicy,
  type Actor,
} from "./a45-ai-kit.js";

export type CacheReq = {
  feature: string;
  modelId: string;
  system: string;
  messages: { role: string; content: string }[];
  requested: boolean;
  personalised: boolean;
  duringAssessment: boolean;
};
export const allowedFeatures = () => getPolicy<string[]>("cache_features", DEFAULT_CACHE_FEATURES);
export async function decide(r: CacheReq) {
  const text = r.messages.map((m) => m.content).join("\n");
  return cacheDecision({
    feature: r.feature,
    allowed: await allowedFeatures(),
    messageCount: r.messages.length,
    promptChars: text.length + r.system.length,
    hasPii: containsSensitive(text),
    duringAssessment: r.duringAssessment,
    requested: r.requested,
    personalised: r.personalised,
  });
}
export async function lookup(r: CacheReq): Promise<{ hit: boolean; text?: string; key?: string }> {
  const d = await decide(r);
  if (!d.cache) return { hit: false };
  const key = cacheKeyOf(r);
  const row = await prisma.a45AiCache.findUnique({ where: { cacheKey: key } }).catch(() => null);
  if (!row || row.expiresAt.getTime() <= Date.now()) return { hit: false, key };
  await prisma.a45AiCache
    .update({ where: { cacheKey: key }, data: { hits: { increment: 1 } } })
    .catch(() => undefined);
  return { hit: true, text: row.response, key };
}
export async function store(r: CacheReq, response: string) {
  const d = await decide(r);
  if (!d.cache || !storableResponse(response)) return false;
  const key = cacheKeyOf(r);
  const ttl = cacheTtlSeconds(r.feature, await getPolicy<number | null>("cache_ttl_seconds", null));
  await prisma.a45AiCache.upsert({
    where: { cacheKey: key },
    create: {
      cacheKey: key,
      feature: r.feature,
      modelId: r.modelId,
      response,
      expiresAt: new Date(Date.now() + ttl * 1000),
    },
    update: { response, hits: 0, expiresAt: new Date(Date.now() + ttl * 1000) },
  });
  return true;
}
export async function setFeatures(actor: Actor, features: string[], ttlSeconds?: number | null) {
  mustAdminAi(actor);
  const clean = [...new Set(features.map((f) => f.trim()).filter(Boolean))];
  if (clean.length > 20) fail(400, "At most 20 features can be cached.");
  if (ttlSeconds != null && (ttlSeconds < 60 || ttlSeconds > 7 * 86_400))
    fail(400, "The lifetime must be between 60 seconds and 7 days.");
  await setPolicy(actor, "cache_features", clean);
  if (ttlSeconds !== undefined) await setPolicy(actor, "cache_ttl_seconds", ttlSeconds);
  await audit(actor.id, "ai.cache.config", "A45AiPolicy", "cache_features", { clean, ttlSeconds });
  return { features: clean, ttlSeconds: ttlSeconds ?? null };
}
export async function purge(actor: Actor, feature?: string) {
  mustAdminAi(actor);
  const r = await prisma.a45AiCache.deleteMany({ where: feature ? { feature } : {} });
  await audit(actor.id, "ai.cache.purge", "A45AiCache", feature ?? "all", { removed: r.count });
  return { removed: r.count };
}
export async function sweepExpired() {
  return (await prisma.a45AiCache.deleteMany({ where: { expiresAt: { lt: new Date() } } })).count;
}
export async function stats(actor: Actor) {
  mustViewAi(actor);
  const rows = await prisma.a45AiCache.findMany({
    select: { feature: true, hits: true, expiresAt: true },
    take: 5000,
  });
  const live = rows.filter((r) => r.expiresAt.getTime() > Date.now());
  return {
    features: await allowedFeatures(),
    entries: live.length,
    hits: live.reduce((s, r) => s + r.hits, 0),
    byFeature: Object.entries(
      live.reduce<Record<string, number>>(
        (m, r) => ({ ...m, [r.feature]: (m[r.feature] ?? 0) + 1 }),
        {},
      ),
    ).map(([feature, entries]) => ({ feature, entries })),
  };
}
