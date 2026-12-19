// A38 LMS016 — caching. A small in-process TTL cache with tags and counters; hot, rarely changing reads (terminology, locales, flags, policies, public config) go through `cached()`.
// Admins see hit rate and can clear a tag or everything. The cache is per-process by design: every entry is short-lived, and writers invalidate their own tag.
import { fail } from "./a35-kit.js";
import { fresh, hitRate } from "./a38-lms-rules.js";
type Entry = { value: unknown; at: number; ttl: number; tags: string[] };
const store = new Map<string, Entry>();
let hits = 0,
  misses = 0,
  evictions = 0;
const MAX = 2000;
// A39 PERF005/033: per-tag TTL overrides (0 = do not cache), per-tag counters, tag versions for versioned keys, and a ring of recent invalidations.
const ttlOverrides = new Map<string, number>(),
  tagCounters = new Map<string, { hits: number; misses: number }>(),
  tagVersions = new Map<string, number>(),
  recentInvalidations: { tag: string; cleared: number; at: number }[] = [];
export const setTtlOverrides = (m: Record<string, number>) => {
  ttlOverrides.clear();
  for (const [t, sec] of Object.entries(m)) ttlOverrides.set(t, sec * 1000);
};
export const tagVersion = (tag: string) => tagVersions.get(tag) ?? 1;
export const bumpTagVersion = (tag: string) => {
  const v = tagVersion(tag) + 1;
  tagVersions.set(tag, v);
  return v;
};
export const counters = () => Object.fromEntries(tagCounters);
export const invalidationRing = () => recentInvalidations.slice(-200);
export const entriesFor = (tag: string) =>
  [...store.entries()]
    .filter(([, e]) => e.tags.includes(tag))
    .map(([k, e]) => ({ key: k, at: e.at, ttl: e.ttl, value: e.value }));
const note = (tags: string[], hit: boolean) => {
  for (const t of tags) {
    const c = tagCounters.get(t) ?? { hits: 0, misses: 0 };
    hit ? c.hits++ : c.misses++;
    tagCounters.set(t, c);
  }
};
export async function cached<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>,
  tags: string[] = [],
  now = Date.now(),
): Promise<T> {
  const over = tags.map((t) => ttlOverrides.get(t)).find((v) => v !== undefined);
  if (over !== undefined) ttlMs = over; // A39 PERF005
  const e = store.get(key);
  if (ttlMs > 0 && e && fresh(e.at, e.ttl, now)) {
    hits++;
    note(tags, true);
    return e.value as T;
  }
  misses++;
  note(tags, false);
  const value = await loader();
  if (ttlMs <= 0) return value;
  if (store.size >= MAX) {
    const oldest = [...store.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) {
      store.delete(oldest[0]);
      evictions++;
    }
  }
  store.set(key, { value, at: now, ttl: ttlMs, tags });
  return value;
}
export const invalidateTag = (tag: string) => {
  let n = 0;
  for (const [k, e] of store)
    if (e.tags.includes(tag)) {
      store.delete(k);
      n++;
    }
  recentInvalidations.push({ tag, cleared: n, at: Date.now() });
  if (recentInvalidations.length > 500) recentInvalidations.splice(0, 100);
  return n;
}; // A39 PERF033: every invalidation is remembered
export const invalidateKey = (key: string) => store.delete(key);
export function stats(actor: { role: string }) {
  if (!["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR"].includes(actor.role))
    return fail(403, "Not allowed.");
  const tags = new Map<string, number>();
  for (const e of store.values()) for (const t of e.tags) tags.set(t, (tags.get(t) ?? 0) + 1);
  return {
    entries: store.size,
    hits,
    misses,
    evictions,
    hitRatePercent: hitRate(hits, misses),
    tags: Object.fromEntries(tags),
  };
}
export function clear(actor: { role: string }, tag?: string) {
  if (!["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role)) return fail(403, "Not allowed.");
  if (tag) return { cleared: invalidateTag(tag) };
  const n = store.size;
  store.clear();
  return { cleared: n };
}
export const __reset = () => {
  store.clear();
  hits = misses = evictions = 0;
};
