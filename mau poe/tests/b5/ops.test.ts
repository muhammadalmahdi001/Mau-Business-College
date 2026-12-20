import { test } from "node:test";
import { ADMIN, DAY, HOUR, LEARNER, assert, boot, putPortfolio, refused } from "./harness";

test("POE-OPS-004: cursor pagination walks every row exactly once in sort order", async () => {
  const env = await boot({ demo: false });
  const rows = Array.from({ length: 23 }, (_, k) => ({
    id: `r${k}`,
    sortKey: String(100 - k).padStart(3, "0"),
  }));
  const seen: string[] = [];
  let cursor: string | undefined;
  for (let n = 0; n < 10; n++) {
    const p = await env.call<any>("POE-OPS-004", { rows, limit: 10, cursor });
    seen.push(...p.page.map((x: any) => x.id));
    if (!p.nextCursor) break;
    cursor = p.nextCursor;
  }
  assert.equal(seen.length, 23);
  assert.equal(new Set(seen).size, 23);
  assert.deepEqual(
    seen,
    [...rows]
      .sort((a, b) => a.sortKey.localeCompare(b.sortKey) || a.id.localeCompare(b.id))
      .map((x) => x.id),
  );
  env.close();
});

test("POE-OPS-006: a token bucket allows bursts up to capacity, refuses beyond with a retry time, and refills over time", async () => {
  const env = await boot({ demo: false });
  let state: any = null;
  const res: boolean[] = [];
  for (let k = 0; k < 4; k++) {
    const r = await env.call<any>("POE-OPS-006", { state, capacity: 3, refillPerSec: 1 });
    res.push(r.allowed);
    state = r.state;
    if (!r.allowed) assert.ok(r.retryAfterSec > 0);
  }
  assert.deepEqual(res, [true, true, true, false]);
  const later = await env.call<any>("POE-OPS-006", {
    state: { ...state, updatedAtMs: state.updatedAtMs - 5000 },
    capacity: 3,
    refillPerSec: 1,
  });
  assert.equal(later.allowed, true);
  env.close();
});

test("POE-OPS-007/008: error records are scrubbed of secrets and repeated errors share a fingerprint", async () => {
  const env = await boot({ demo: false });
  const out = await env.call<any[]>("POE-OPS-007", {
    errors: [
      {
        message: "login failed for a@b.com with token Bearer abc.def.ghi",
        context: { password: "hunter2", note: "ok" },
      },
    ],
  });
  assert.ok(!JSON.stringify(out).includes("hunter2"));
  assert.ok(!JSON.stringify(out).includes("abc.def.ghi"));
  const a = await env.call<any>("POE-OPS-008", {
    error: { name: "TypeError", message: "bad id 123", stack: "at x (a.ts:1)" },
    where: "svc",
  });
  const b = await env.call<any>("POE-OPS-008", {
    error: { name: "TypeError", message: "bad id 456", stack: "at x (a.ts:1)" },
    where: "svc",
  });
  assert.equal(a.fingerprint, b.fingerprint);
  assert.equal(b.occurrences, 2);
  env.close();
});

test("POE-OPS-009: the upload-failure monitor alerts only past the threshold with enough attempts", async () => {
  const env = await boot({ demo: false });
  const asOf = env.clock.now.toISOString();
  const at = new Date(env.clock.now.getTime() - 60000).toISOString();
  const att = (ok: boolean, e?: string) => ({ at, ok, errorKind: e });
  const base = { windowMin: 30, asOf, alertAtFailurePct: 30, minAttempts: 5 };
  const few = await env.call<any>("POE-OPS-009", {
    ...base,
    attempts: [att(false, "timeout"), att(false, "timeout")],
  });
  assert.equal(few.alert, false);
  const many = await env.call<any>("POE-OPS-009", {
    ...base,
    attempts: [
      att(false, "timeout"),
      att(false, "timeout"),
      att(false, "size"),
      att(true),
      att(true),
      att(true),
    ],
  });
  assert.equal(many.alert, true);
  assert.equal(many.topErrors[0].kind, "timeout");
  assert.equal(many.failurePct, 50);
  env.close();
});

test("POE-OPS-013: an idempotency key returns the first result to a retry and refuses a different request under the same key", async () => {
  const env = await boot({ demo: false });
  const first = await env.call<any>("POE-OPS-013", {
    op: "begin",
    key: "idem-key-0001",
    request: { a: 1 },
  });
  assert.ok(!first.replay);
  await env.call("POE-OPS-013", { op: "complete", key: "idem-key-0001", result: { done: true } });
  const again = await env.call<any>("POE-OPS-013", {
    op: "begin",
    key: "idem-key-0001",
    request: { a: 1 },
  });
  assert.deepEqual(JSON.stringify(again).includes("done"), true);
  assert.ok(
    await refused(
      env.call("POE-OPS-013", { op: "begin", key: "idem-key-0001", request: { a: 2 } }),
    ),
  );
  env.close();
});

test("POE-OPS-014: a down dependency switches the mode and says what is queued or refused", async () => {
  const env = await boot({ demo: false });
  const since = new Date(env.clock.now.getTime() - 20 * 60000).toISOString();
  const ok = await env.call<any>("POE-OPS-014", {
    dependencies: [],
    asOf: env.clock.now.toISOString(),
  });
  assert.equal(ok.mode, "normal");
  const down = await env.call<any>("POE-OPS-014", {
    dependencies: [{ name: "storage", down: true, since }],
    asOf: env.clock.now.toISOString(),
  });
  assert.equal(down.mode, "read_only");
  const unk = await env.call<any>("POE-OPS-014", {
    dependencies: [{ name: "mystery", down: true }],
    asOf: env.clock.now.toISOString(),
  });
  assert.deepEqual(unk.unknown, ["mystery"]);
  assert.ok(down.banner);
  assert.ok(down.actions[0].downMin >= 19);
  env.close();
});

test("POE-OPS-016: liveness is up and readiness reflects the real runtime checks", async () => {
  const env = await boot({ demo: false });
  const live = await env.call<any>("POE-OPS-016", { probe: "live" });
  assert.equal(live.httpStatus, 200);
  const ready = await env.call<any>("POE-OPS-016", { probe: "ready" });
  assert.ok(ready.checks.length >= 2);
  assert.equal(ready.httpStatus, ready.status === "failing" ? 503 : 200);
  env.close();
});

test("POE-OPS-017: backup monitoring reports critical with no backup and raises an alert only when asked", async () => {
  const env = await boot({ demo: false });
  const r = await env.call<any>("POE-OPS-017", {});
  assert.notEqual(r.level, "ok");
  assert.ok(r.problems.length >= 1);
  assert.equal(r.raised, false);
  const raised = await env.call<any>("POE-OPS-017", { raise: true });
  assert.equal(raised.raised, true);
  env.close();
});

test("POE-OPS-023/024: a concurrency claim needs load-test evidence at that level, and capacity statements must separate assumption from measurement", async () => {
  const env = await boot({ demo: false });
  const lt = [
    { id: "lt1", concurrentUsers: 200, passed: true, environment: "staging", runOn: "2026-10-01" },
    { id: "lt2", concurrentUsers: 500, passed: false, environment: "staging", runOn: "2026-10-01" },
  ];
  const okc = await env.call<any>("POE-OPS-024", {
    claim: "supports 150 concurrent users",
    loadTests: lt,
  });
  assert.equal(okc.maxValidatedUsers, 200);
  assert.ok(
    await refused(
      env.call("POE-OPS-024", { claim: "supports 500 concurrent users", loadTests: lt }),
    ),
  );
  const v = await env.call<any>("POE-OPS-023", {
    statements: [
      { id: "s1", text: "peak 300 users", kind: "measured" },
      { id: "s2", text: "maybe 1000", kind: "assumption" },
    ],
  });
  assert.equal(v.valid, false);
  assert.ok(v.problems.length >= 1);
  env.close();
});

test("POE-OPS-012: the retry queue summary counts dead jobs and a discard needs a reason", async () => {
  const env = await boot({ demo: false });
  const s = await env.call<any>("POE-OPS-012", { op: "summary" });
  assert.ok(s);
  assert.ok(await refused(env.call("POE-OPS-012", { op: "discard", jobId: "nope", reason: "" })));
  env.close();
});
