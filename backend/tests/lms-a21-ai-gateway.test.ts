import test from "node:test";
import assert from "node:assert/strict";
import { dailyAiLimit, burstAiLimit, estimateAiCost } from "../src/lib/ai-quota.js";
import { ConcurrencyLimiter, OverloadedError } from "../src/lib/concurrency-limiter.js";

test("AI049: daily quota defaults by role and can be overridden or disabled", () => {
  assert.equal(dailyAiLimit("STUDENT", {}), 100);
  assert.equal(dailyAiLimit("TRAINER", {}), 300);
  assert.equal(dailyAiLimit("STUDENT", { AI_DAILY_LIMIT_STUDENT: "20" }), 20);
  assert.equal(dailyAiLimit("TRAINER", { AI_DAILY_LIMIT_DEFAULT: "50" }), 50);
  assert.equal(dailyAiLimit("STUDENT", { AI_DAILY_LIMIT_STUDENT: "0" }), 0);
  assert.equal(dailyAiLimit("STUDENT", { AI_DAILY_LIMIT_STUDENT: "abc" }), 100);
});
test("AI050: per-minute burst limit defaults by role and can be overridden or disabled", () => {
  assert.equal(burstAiLimit("STUDENT", {}), 10);
  assert.equal(burstAiLimit("TRAINER", {}), 30);
  assert.equal(burstAiLimit("STUDENT", { AI_BURST_PER_MINUTE_STUDENT: "3" }), 3);
  assert.equal(burstAiLimit("TRAINER", { AI_BURST_PER_MINUTE_DEFAULT: "5" }), 5);
  assert.equal(burstAiLimit("STUDENT", { AI_BURST_PER_MINUTE_STUDENT: "0" }), 0);
  assert.equal(burstAiLimit("STUDENT", { AI_BURST_PER_MINUTE_STUDENT: "-2" }), 10);
});
test("AI054: cost is estimated only when prices are configured", () => {
  assert.equal(estimateAiCost(4000, 4000, {}), null);
  assert.equal(
    estimateAiCost(4000, 8000, {
      AI_COST_PER_1K_INPUT_TOKENS: "1",
      AI_COST_PER_1K_OUTPUT_TOKENS: "2",
    }),
    5,
  );
});
test("AI069/AI070: at most N calls run at once, extras wait in order, and a full queue is refused", async () => {
  const lim = new ConcurrencyLimiter(2, 1);
  let running = 0,
    peak = 0;
  const order: number[] = [];
  const releases: (() => void)[] = [];
  const job = (n: number) =>
    lim.run(async () => {
      running++;
      peak = Math.max(peak, running);
      order.push(n);
      await new Promise<void>((r) => releases.push(r));
      running--;
    });
  const a = job(1),
    b = job(2),
    c = job(3); // 1,2 run; 3 queues
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(lim.stats.active, 2);
  assert.equal(lim.stats.queued, 1);
  await assert.rejects(() => job(4), OverloadedError); // queue of 1 is full
  releases.shift()!();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(order, [1, 2, 3]);
  assert.equal(peak, 2);
  while (releases.length) {
    releases.shift()!();
    await new Promise((r) => setImmediate(r));
  }
  await Promise.all([a, b, c]);
  assert.equal(lim.stats.active, 0);
  assert.equal(lim.stats.queued, 0);
});
test("AI069: a failing job frees its slot", async () => {
  const lim = new ConcurrencyLimiter(1, 1);
  await assert.rejects(
    () =>
      lim.run(async () => {
        throw new Error("boom");
      }),
    /boom/,
  );
  assert.equal(await lim.run(async () => "ok"), "ok");
});
