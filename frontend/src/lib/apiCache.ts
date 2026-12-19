// A40 UX021 — fewer unnecessary reloads. `cachedFetch` reuses a GET for the time the server's cache policy allows (sign-in, exams, fees, notifications and personal calendar writes are never cached); `optimistic` applies a change to the screen at once and rolls it back if the request fails. `invalidate(prefix)` after a write.
import { apiFetch } from "./api";
type Entry = { at: number; ttl: number; value: unknown };
const store = new Map<string, Entry>(),
  inflight = new Map<string, Promise<unknown>>();
let policy: { prefix: string; ttlSeconds: number }[] | null = null;
const NEVER = [
  /^\/auth/,
  /^\/exams/,
  /^\/fees|^\/finance|^\/payments/,
  /^\/notifications/,
  /^\/registry-(ux|cal)40\/(study|reminders|revision)/,
];
async function ttlFor(path: string): Promise<number> {
  const p = path.split("?")[0];
  if (NEVER.some((r) => r.test(p))) return 0;
  if (!policy) {
    try {
      policy = (
        await apiFetch<{ policy: { prefix: string; ttlSeconds: number }[] }>(
          "/registry-ux40/cache-policy",
        )
      ).policy;
    } catch {
      policy = [];
    }
  }
  return policy.find((c) => p.startsWith(c.prefix))?.ttlSeconds ?? 0;
}
export async function cachedFetch<T>(path: string): Promise<T> {
  const hit = store.get(path);
  if (hit && Date.now() - hit.at < hit.ttl * 1000) return hit.value as T;
  const running = inflight.get(path);
  if (running) return running as Promise<T>;
  const p = (async () => {
    const ttl = await ttlFor(path),
      value = await apiFetch<T>(path);
    if (ttl > 0) store.set(path, { at: Date.now(), ttl, value });
    return value;
  })().finally(() => inflight.delete(path));
  inflight.set(path, p);
  return p;
}
export const invalidate = (prefix = "") => {
  for (const k of [...store.keys()]) if (k.startsWith(prefix)) store.delete(k);
};
export async function optimistic<S>(
  apply: (s: S) => S,
  current: S,
  set: (s: S) => void,
  request: () => Promise<unknown>,
  invalidatePrefix = "",
): Promise<boolean> {
  set(apply(current));
  try {
    await request();
    invalidate(invalidatePrefix);
    return true;
  } catch {
    set(current);
    return false;
  }
}
