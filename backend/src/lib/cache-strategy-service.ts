// A39 PERF005 — caching strategy. Administrators set a time-to-live per cache tag (0 turns caching off for that tag); load() applies the policy table to the in-process cache at start-up and after every change. report() shows each tag's entries, hit rate and policy so the strategy can be tuned from evidence. Tag versions give callers a way to build versioned keys that never need clearing.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { cachePolicyProblem } from "./a39-perf-rules.js";
import { counters, setTtlOverrides, stats } from "./response-cache-service.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"];
export async function load() {
  const rows = await prisma.cachePolicy.findMany({ take: 500 }).catch(() => []);
  setTtlOverrides(Object.fromEntries(rows.map((r) => [r.tag, r.ttlSeconds])));
  return rows.length;
}
export async function setPolicy(
  actor: { id: string; role: string },
  p: { tag: string; ttlSeconds: number; note?: string },
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = cachePolicyProblem(p);
  if (bad) return fail(400, bad);
  const row = await prisma.cachePolicy.upsert({
    where: { tag: p.tag },
    create: { tag: p.tag, ttlSeconds: p.ttlSeconds, note: p.note ?? null, updatedById: actor.id },
    update: {
      ttlSeconds: p.ttlSeconds,
      note: p.note ?? null,
      updatedById: actor.id,
      updatedAt: new Date(),
    },
  });
  await load();
  await audit(actor.id, "CACHE_POLICY_SET", "CachePolicy", row.id, {
    tag: p.tag,
    ttl: p.ttlSeconds,
  });
  return row;
}
export async function removePolicy(actor: { id: string; role: string }, tag: string) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.cachePolicy.deleteMany({ where: { tag } });
  if (!r.count) return fail(404, "No such policy.");
  await load();
  await audit(actor.id, "CACHE_POLICY_SET", "CachePolicy", tag, { removed: true });
  return { removed: true };
}
export async function report(actor: { role: string }) {
  const s = stats(actor) as ReturnType<typeof stats> & { tags: Record<string, number> };
  const pol = await prisma.cachePolicy.findMany({ take: 500 }),
    c = counters();
  const tags = [
    ...new Set([...Object.keys(s.tags), ...Object.keys(c), ...pol.map((p) => p.tag)]),
  ].sort();
  return {
    overall: {
      entries: s.entries,
      hits: s.hits,
      misses: s.misses,
      hitRatePercent: s.hitRatePercent,
    },
    tags: tags.map((t) => {
      const k = c[t] ?? { hits: 0, misses: 0 };
      return {
        tag: t,
        entries: s.tags[t] ?? 0,
        hits: k.hits,
        misses: k.misses,
        hitRatePercent: k.hits + k.misses ? Math.round((k.hits / (k.hits + k.misses)) * 100) : null,
        ttlSeconds: pol.find((p) => p.tag === t)?.ttlSeconds ?? null,
      };
    }),
  };
}
