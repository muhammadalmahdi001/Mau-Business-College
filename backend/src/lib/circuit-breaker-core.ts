// A39 PERF029 — circuit-breaker runtime with no database dependency, so outbound clients (SMS, e-mail, library look-ups) can use it. guard(name, fn) runs fn unless the circuit is open; consecutive failures open it, after the cooldown one trial call is let through (half-open) and success closes it. State is per process. circuit-breaker-service adds the admin view, configuration and the persistent transition log through onTransition.
import {
  circuitAllows,
  circuitCfgProblem,
  circuitFailure,
  circuitSuccess,
  newCircuit,
  type Circuit,
  type CircuitCfg,
} from "./a39-perf-rules.js";
const circuits = new Map<string, Circuit>(),
  cfgs = new Map<string, CircuitCfg>();
export const DEFAULT_CIRCUIT: CircuitCfg = { threshold: 5, cooldownMs: 30_000 };
type Listener = (name: string, from: string, to: string, detail?: string) => void;
let listener: Listener | null = null;
export const onTransition = (l: Listener | null) => {
  listener = l;
};
export const configOf = (name: string): CircuitCfg => cfgs.get(name) ?? DEFAULT_CIRCUIT;
export function configure(name: string, cfg: CircuitCfg) {
  const bad = circuitCfgProblem(cfg);
  if (bad) throw Object.assign(new Error(bad), { status: 400 });
  cfgs.set(name, cfg);
}
const set = (name: string, next: Circuit, detail?: string) => {
  const prev = circuits.get(name) ?? newCircuit();
  circuits.set(name, next);
  if (prev.state !== next.state) {
    try {
      listener?.(name, prev.state, next.state, detail);
    } catch {
      /* logging must never break a call */
    }
  }
};
export class CircuitOpenError extends Error {
  status = 503;
  constructor(
    public circuit: string,
    public retryInSeconds: number,
  ) {
    super(
      `The ${circuit} service is temporarily unavailable. Try again in about ${retryInSeconds} seconds.`,
    );
  }
}
export async function guard<T>(
  name: string,
  fn: () => Promise<T>,
  now: () => number = Date.now,
): Promise<T> {
  const cfg = configOf(name),
    cur = circuits.get(name) ?? newCircuit(),
    gate = circuitAllows(cur, cfg, now());
  if (!gate.allow)
    throw new CircuitOpenError(
      name,
      Math.max(1, Math.ceil((cfg.cooldownMs - (now() - (cur.openedAt ?? now()))) / 1000)),
    );
  if (gate.circuit !== cur) set(name, gate.circuit);
  try {
    const out = await fn();
    set(name, circuitSuccess(gate.circuit));
    return out;
  } catch (e) {
    set(
      name,
      circuitFailure(circuits.get(name) ?? gate.circuit, cfg, now()),
      (e as Error).message?.slice(0, 200),
    );
    throw e;
  }
}
/** A fetch that counts network errors and 5xx answers as failures. */
export const guardedFetch = (name: string, f: typeof fetch = fetch): typeof fetch =>
  (async (input, init) =>
    guard(name, async () => {
      const r = await f(input, init);
      if (r.status >= 500) throw new Error(`HTTP ${r.status}`);
      return r;
    })) as typeof fetch;
export const snapshot = () =>
  [...circuits.entries()].map(([name, c]) => ({
    name,
    state: c.state,
    failures: c.failures,
    openedAt: c.openedAt ? new Date(c.openedAt) : null,
    config: configOf(name),
  }));
export const reset = (name: string) => {
  const had = circuits.has(name);
  set(name, newCircuit(), "reset by administrator");
  return had;
};
