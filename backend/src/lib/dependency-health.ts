// A20 (PERF028/PERF030) — one place that records how every outbound dependency (AI provider, Moodle, library sources,
// Virtual Lab ...) is behaving, and applies one timeout/retry/circuit policy where a caller opts in.
// In-memory by design: it describes this process since it started, which is what an operator needs to see "is it failing now".
import { CircuitBreaker, CircuitOpenError, retry, withTimeout } from "./resilience.js";

export type DependencyLevel = "healthy" | "degraded" | "failing" | "idle";

export type DependencyStats = {
  name: string;
  calls: number;
  failures: number;
  consecutiveFailures: number;
  lastOkAt: number | null;
  lastFailAt: number | null;
  lastError: string | null;
  lastMs: number | null;
  circuit: "closed" | "open" | "half-open";
};

export const POLICY = {
  timeoutMs: 15_000,
  retries: 1,
  baseMs: 300,
  failureThreshold: 5,
  cooldownMs: 30_000,
} as const;

/** Pure: classify a dependency from its counters. */
export function dependencyLevel(
  s: Pick<DependencyStats, "calls" | "consecutiveFailures" | "lastOkAt" | "lastFailAt" | "circuit">,
): DependencyLevel {
  if (s.calls === 0) return "idle";
  if (s.circuit === "open" || s.consecutiveFailures >= 3) return "failing";
  if (s.consecutiveFailures > 0) return "degraded";
  return "healthy";
}

/** Pure: should this error be retried? Timeouts, network errors, 429 and 5xx yes; 4xx and open circuits no. */
export function isTransient(e: unknown): boolean {
  if (e instanceof CircuitOpenError) return false;
  const status =
    (e as { status?: number; httpStatus?: number })?.status ??
    (e as { httpStatus?: number })?.httpStatus;
  if (typeof status === "number") return status === 429 || status >= 500;
  return true; // no status: network failure or timeout
}

type Entry = { stats: DependencyStats; breaker: CircuitBreaker };
const registry = new Map<string, Entry>();

function entry(name: string): Entry {
  let e = registry.get(name);
  if (!e) {
    e = {
      stats: {
        name,
        calls: 0,
        failures: 0,
        consecutiveFailures: 0,
        lastOkAt: null,
        lastFailAt: null,
        lastError: null,
        lastMs: null,
        circuit: "closed",
      },
      breaker: new CircuitBreaker({
        failureThreshold: POLICY.failureThreshold,
        cooldownMs: POLICY.cooldownMs,
      }),
    };
    registry.set(name, e);
  }
  return e;
}

export function recordOutcome(
  name: string,
  ok: boolean,
  ms: number,
  error?: unknown,
  now: number = Date.now(),
): void {
  const { stats } = entry(name);
  stats.calls++;
  stats.lastMs = Math.round(ms);
  if (ok) {
    stats.consecutiveFailures = 0;
    stats.lastOkAt = now;
  } else {
    stats.failures++;
    stats.consecutiveFailures++;
    stats.lastFailAt = now;
    stats.lastError = (error instanceof Error ? error.message : String(error ?? "failed")).slice(
      0,
      200,
    );
  }
}

/** Run `fn` against a named dependency with timeout, bounded retry (transient errors only) and a circuit breaker; records the outcome. */
export async function callDependency<T>(
  name: string,
  fn: (signal: AbortSignal) => Promise<T>,
  o: { timeoutMs?: number; retries?: number; baseMs?: number } = {},
): Promise<T> {
  const e = entry(name);
  const t0 = Date.now();
  try {
    const out = await e.breaker.run(() =>
      retry((_a) => withTimeout(fn, o.timeoutMs ?? POLICY.timeoutMs, name), {
        retries: o.retries ?? POLICY.retries,
        baseMs: o.baseMs ?? POLICY.baseMs,
        shouldRetry: isTransient,
      }),
    );
    recordOutcome(name, true, Date.now() - t0);
    return out;
  } catch (err) {
    if (!(err instanceof CircuitOpenError)) recordOutcome(name, false, Date.now() - t0, err);
    throw err;
  } finally {
    e.stats.circuit = e.breaker.state;
  }
}

export function dependencySnapshot(): (DependencyStats & { level: DependencyLevel })[] {
  return [...registry.values()]
    .map(({ stats, breaker }) => {
      const s = { ...stats, circuit: breaker.state };
      return { ...s, level: dependencyLevel(s) };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function resetDependencies(): void {
  registry.clear();
}
