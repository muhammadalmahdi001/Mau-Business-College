// A39 PERF033 — cache invalidation correctness. invalidate() clears a tag with a stated reason and writes a CacheInvalidationLog row (who, what, how many entries); verify() re-runs a cached entry's loader-independent check: it compares what the cache holds for a tag against a fresh read the administrator supplies per key (verifyEntry) and reports stale entries, so a missed invalidation shows up; recent() merges the log with in-process invalidations that code made on its own (setting changes, policy edits).
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { invalidationProblem, staleVerdict } from "./a39-perf-rules.js";
import {
  bumpTagVersion,
  entriesFor,
  invalidateTag,
  invalidationRing,
  tagVersion,
} from "./response-cache-service.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"],
  READ = [...ADMINS, "AUDITOR"];
export async function invalidate(actor: { id: string; role: string }, tag: string, reason: string) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = invalidationProblem({ tag, reason });
  if (bad) return fail(400, bad);
  const cleared = invalidateTag(tag.trim()),
    version = bumpTagVersion(tag.trim());
  await prisma.cacheInvalidationLog.create({
    data: { tag: tag.trim(), keysCleared: cleared, reason: reason.trim(), byId: actor.id },
  });
  await audit(actor.id, "CACHE_INVALIDATED", "Cache", tag, { cleared, reason });
  return { tag, cleared, version };
}
/** Compare one cached entry with a freshly loaded value (supplied by the caller who knows how to load it). */
export async function verifyEntry(
  actor: { role: string },
  tag: string,
  key: string,
  freshValue: unknown,
) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const e = entriesFor(tag).find((x) => x.key === key);
  if (!e) return { tag, key, verdict: "not_cached" as const };
  return { tag, key, verdict: staleVerdict(e.value, freshValue), cachedAt: new Date(e.at) };
}
export async function tagReport(actor: { role: string }, tag: string) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const es = entriesFor(tag),
    now = Date.now();
  return {
    tag,
    version: tagVersion(tag),
    entries: es.length,
    expiredButHeld: es.filter((e) => now - e.at > e.ttl).length,
    oldestAgeSeconds: es.length
      ? Math.round((now - Math.min(...es.map((e) => e.at))) / 1000)
      : null,
  };
}
export async function recent(actor: { role: string }) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  return {
    logged: await prisma.cacheInvalidationLog.findMany({ orderBy: { at: "desc" }, take: 50 }),
    inProcess: invalidationRing()
      .slice(-50)
      .reverse()
      .map((r) => ({ ...r, at: new Date(r.at) })),
  };
}
