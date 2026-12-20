import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../src/backend/runtime/app";
import { seedDemo } from "../../src/backend/runtime/demo-seed";
import { seedDemoF2 } from "../../src/backend/runtime/demo-seed-f2";
import { seedDemoF3 } from "../../src/backend/runtime/demo-seed-f3";
import { seedDemoF4c } from "../../src/backend/runtime/demo-seed-f4c";
import { handleBff } from "../../src/backend/bff";

const learner = { id: "L1", roles: ["student"] } as never;
const assessor = { id: "A1", roles: ["internal_assessor"] } as never;
const verifier = { id: "V1", roles: ["internal_verifier"] } as never;
const trainer = { id: "T1", roles: ["trainer"] } as never;
async function boot() {
  const app = createApp({
    secret: "test-secret-test-secret-test-secret",
    dataDir: undefined as never,
  } as never);
  await seedDemo(app);
  await seedDemoF2(app).catch(() => undefined);
  await seedDemoF3(app).catch(() => undefined);
  await seedDemoF4c(app);
  return app;
}
const get = (app: any, path: string, a: any) =>
  handleBff(
    app,
    {
      method: "GET",
      path: "/api/poe/v1" + path.split("?")[0],
      query: new URLSearchParams(path.split("?")[1] ?? ""),
      readJson: async () => null,
    },
    a,
  );

test("assessor dashboard counts workload, turnaround and feedback from real records", async () => {
  const app = await boot();
  const r: any = await get(app, "/dash/assessor", assessor);
  assert.equal(r.status, 200);
  assert.equal(r.body.perWeek.length, 8);
  assert.ok(r.body.turnaround.completed >= 8);
  assert.ok(r.body.turnaround.medianDays >= 2 && r.body.turnaround.medianDays <= 4);
  assert.equal(r.body.feedback.given, 5);
  assert.equal(r.body.feedback.acknowledged, 3);
  assert.equal(r.body.feedback.readPct, 60);
});

test("on-time share reflects the reviews that finished after their due date", async () => {
  const app = await boot();
  const r: any = await get(app, "/dash/assessor", assessor);
  assert.ok(r.body.turnaround.onTimePct < 100);
  assert.ok(r.body.turnaround.onTimePct > 0);
});

test("assessor decisions list filters by outcome and pages", async () => {
  const app = await boot();
  const all: any = (await get(app, "/dash/assessor/decisions?limit=5", assessor)).body;
  assert.ok(all.items.length <= 5);
  const f: any = (await get(app, "/dash/assessor/decisions?outcome=competent", assessor)).body;
  assert.ok(f.items.every((x: any) => x.outcome === "competent"));
});

test("assessor learners lists only the assessor’s own portfolios", async () => {
  const app = await boot();
  const r: any = (await get(app, "/dash/assessor/learners", assessor)).body;
  assert.equal(r.buckets.length, 4);
  const other: any = (
    await get(app, "/dash/assessor/learners", { id: "A9", roles: ["internal_assessor"] } as never)
  ).body;
  assert.equal(other.learners.length, 0);
});

test("assessor screens refuse other roles", async () => {
  const app = await boot();
  for (const a of [learner, verifier, trainer])
    assert.equal((await get(app, "/dash/assessor", a)).status, 403);
});

test("verifier dashboard shapes findings, verdicts and actions", async () => {
  const app = await boot();
  const r: any = await get(app, "/dash/verifier", verifier);
  assert.equal(r.status, 200);
  assert.equal(r.body.findings.perWeek.length, 8);
  assert.equal(
    r.body.findings.total,
    r.body.findings.critical + r.body.findings.major + r.body.findings.minor,
  );
});

test("consistency compares assessors only when there are enough decisions", async () => {
  const app = await boot();
  const r: any = (await get(app, "/dash/verifier/consistency", verifier)).body;
  assert.ok(r.assessors.length >= 1);
  for (const a of r.assessors) assert.equal(a.enoughToCompare, a.decisions >= r.note.minDecisions);
});

test("verifier screens refuse assessors and learners", async () => {
  const app = await boot();
  for (const a of [learner, assessor])
    assert.equal((await get(app, "/dash/verifier/consistency", a)).status, 403);
});

test("trainer dashboard groups learners by engagement and shows 28 days of activity", async () => {
  const app = await boot();
  const r: any = await get(app, "/dash/trainer", trainer);
  assert.equal(r.status, 200);
  assert.equal(r.body.activity.perDay.length, 28);
  const e = r.body.engagement;
  assert.equal(e.active + e.quiet + e.idle, r.body.learners);
});

test("trainer group table is sorted with the least covered first", async () => {
  const app = await boot();
  const r: any = (await get(app, "/dash/trainer/cohort", trainer)).body;
  const pcts = r.learners.map((x: any) => x.coveredPct);
  assert.deepEqual(
    [...pcts].sort((a: number, b: number) => a - b),
    pcts,
  );
});

test("trainer screens refuse learners and assessors", async () => {
  const app = await boot();
  for (const a of [learner, assessor])
    assert.equal((await get(app, "/dash/trainer/cohort", a)).status, 403);
});
