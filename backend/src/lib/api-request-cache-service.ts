// A40 UX021 — fewer unnecessary page reloads. The client helper `cachedFetch` / `optimistic` (lib/apiCache.ts) asks this service which GET paths may be reused and for how long; sensitive paths (sign-in, exams, fees, notifications, personal calendar writes) are never cached. `audit` fails if the policy ever lists a forbidden path.
import { CACHE_POLICY, cachePolicyProblems, cacheTtlFor } from "./a40-ux-rules.js";
export const policy = () => CACHE_POLICY;
export const ttl = (path: string) => ({ path, ttlSeconds: cacheTtlFor(path) });
export const audit = () => {
  const problems = cachePolicyProblems();
  return { ok: problems.length === 0, problems };
};
