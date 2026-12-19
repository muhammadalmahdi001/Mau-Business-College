import test from "node:test";
import assert from "node:assert/strict";
import {
  callDependency,
  dependencyLevel,
  dependencySnapshot,
  isTransient,
  recordOutcome,
  resetDependencies,
} from "../src/lib/dependency-health.js";

test("level classification", () => {
  const base = {
    calls: 1,
    consecutiveFailures: 0,
    lastOkAt: 1,
    lastFailAt: null,
    circuit: "closed" as const,
  };
  assert.equal(dependencyLevel({ ...base, calls: 0 }), "idle");
  assert.equal(dependencyLevel(base), "healthy");
  assert.equal(dependencyLevel({ ...base, consecutiveFailures: 1 }), "degraded");
  assert.equal(dependencyLevel({ ...base, consecutiveFailures: 3 }), "failing");
  assert.equal(dependencyLevel({ ...base, circuit: "open" }), "failing");
});
test("transient errors", () => {
  assert.equal(isTransient({ status: 503 }), true);
  assert.equal(isTransient({ status: 429 }), true);
  assert.equal(isTransient({ status: 400 }), false);
  assert.equal(isTransient(new Error("network")), true);
});
test("success and failure are recorded; a transient failure is retried once", async () => {
  resetDependencies();
  let n = 0;
  const v = await callDependency(
    "lib",
    async () => {
      if (n++ === 0) throw new Error("blip");
      return 7;
    },
    { baseMs: 1 },
  );
  assert.equal(v, 7);
  assert.equal(n, 2);
  const s = dependencySnapshot().find((d) => d.name === "lib")!;
  assert.equal(s.calls, 1);
  assert.equal(s.level, "healthy");
});
test("a permanent 4xx is not retried and is recorded as a failure", async () => {
  resetDependencies();
  let n = 0;
  await assert.rejects(
    callDependency(
      "api",
      async () => {
        n++;
        throw Object.assign(new Error("bad"), { status: 400 });
      },
      { baseMs: 1 },
    ),
  );
  assert.equal(n, 1);
  const s = dependencySnapshot().find((d) => d.name === "api")!;
  assert.equal(s.failures, 1);
  assert.equal(s.lastError, "bad");
  assert.equal(s.level, "degraded");
});
test("repeated failures open the circuit and further calls fail fast", async () => {
  resetDependencies();
  for (let i = 0; i < 5; i++)
    await assert.rejects(
      callDependency(
        "down",
        async () => {
          throw Object.assign(new Error("x"), { status: 400 });
        },
        { retries: 0 },
      ),
    );
  let ran = false;
  await assert.rejects(
    callDependency("down", async () => {
      ran = true;
    }),
    /circuit open/,
  );
  assert.equal(ran, false);
  assert.equal(dependencySnapshot().find((d) => d.name === "down")!.level, "failing");
});
test("recordOutcome tracks timing", () => {
  resetDependencies();
  recordOutcome("m", true, 12.4);
  assert.equal(dependencySnapshot()[0].lastMs, 12);
});
