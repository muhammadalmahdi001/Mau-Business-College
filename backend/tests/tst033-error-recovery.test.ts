import test from "node:test";
import assert from "node:assert/strict";
import * as CB from "../src/lib/circuit-breaker-core.js";
import * as C from "../src/lib/a35-com-rules.js";
import * as D from "../src/lib/a44-dev-rules.js";
import * as A from "../src/lib/a45-ai-rules.js";
// A45 TST033 — error recovery: circuit breaker, retries, error grouping, provider failover.
test("a failing dependency opens the circuit and calls stop, then it recovers", async () => {
  const name = "tst033-dep";
  CB.reset(name);
  const cfg = CB.configOf(name);
  let t = 1_000_000;
  const clock = () => t;
  const bad = async () => {
    throw new Error("down");
  };
  for (let i = 0; i < 20; i++) {
    try {
      await CB.guard(name, bad, clock);
    } catch (e) {
      if (e instanceof CB.CircuitOpenError) break;
    }
  }
  await assert.rejects(
    () => CB.guard(name, async () => "ok", clock),
    (e: any) => e instanceof CB.CircuitOpenError && e.status === 503 && e.retryInSeconds >= 0,
  );
  t += 10 * 60_000; // long after the cool-down
  assert.equal(await CB.guard(name, async () => "ok", clock), "ok");
  assert.equal(await CB.guard(name, async () => "ok2", clock), "ok2");
  CB.reset(name);
  assert.ok(cfg);
});
test("a circuit config with nonsense is refused", () => {
  assert.throws(
    () => CB.configure("tst033-x", { failureThreshold: -1 } as never),
    (e: any) => e.status === 400,
  );
});
test("retry backoff grows and stops; the dead letter is the end of the line", () => {
  const now = new Date();
  let attempts = 1;
  let state = C.afterFailure(attempts, "transient" as never, now);
  const waits: number[] = [];
  while (state.status === "failed") {
    waits.push(state.nextAttemptAt!.getTime() - now.getTime());
    attempts++;
    state = C.afterFailure(attempts, "transient" as never, now);
  }
  assert.equal(state.status, "dead");
  assert.ok(waits.length >= 3);
  for (let i = 1; i < waits.length; i++) assert.ok(waits[i] >= waits[i - 1]);
});
test("the same failure with different ids groups into one error", () => {
  const a = D.fingerprint("Cannot read user 5f8a9b1c2d3e4f5a6b7c8d9e", "at x (a.ts:1:1)");
  const b = D.fingerprint("Cannot read user 0a1b2c3d4e5f60718293a4b5", "at x (a.ts:1:1)");
  assert.equal(a, b);
  assert.notEqual(a, D.fingerprint("Something else broke", "at y (b.ts:2:2)"));
});
test("a resolved error that comes back is a regression", () => {
  assert.ok(D.isRegression("resolved"));
  assert.ok(!D.isRegression("open"));
  assert.ok(D.errorStatusNext("resolved", "open"));
  assert.ok(!D.errorStatusNext("open", "open"));
});
test("AI provider failover demotes an unhealthy provider and keeps the order of the rest", () => {
  const f = A.failoverOrder(
    ["anthropic", "openai"],
    [
      {
        provider: "anthropic",
        keyed: true,
        approved: true,
        circuit: "open",
        consecutiveFailures: 5,
      },
      { provider: "openai", keyed: true, approved: true, circuit: "closed" },
    ],
  );
  assert.equal(f.order[0], "openai");
  assert.ok(f.demoted.includes("anthropic"));
  const g = A.failoverOrder(
    ["anthropic", "openai"],
    [
      { provider: "anthropic", keyed: false, approved: true },
      { provider: "openai", keyed: true, approved: true },
    ],
  );
  assert.ok(!g.order.includes("anthropic") || g.order[0] === "openai");
});
test("health turns failing when most calls fail", () => {
  assert.equal(A.healthOf({ calls: 0, failures: 0, p95Ms: 0 }).level, "idle");
  assert.equal(A.healthOf({ calls: 100, failures: 60, p95Ms: 100 }).level, "failing");
  assert.equal(A.healthOf({ calls: 100, failures: 0, p95Ms: 100 }).level, "healthy");
});
