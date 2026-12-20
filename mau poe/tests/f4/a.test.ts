import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../src/backend/runtime/app";
import { seedDemo } from "../../src/backend/runtime/demo-seed";
import { seedDemoF4a } from "../../src/backend/runtime/demo-seed-f4a";
import { handleBff } from "../../src/backend/bff";

const learner = { id: "L1", roles: ["student"] } as never;
const other = { id: "L2", roles: ["student"] } as never;
const assessor = { id: "A1", roles: ["internal_assessor"] } as never;
async function boot(seed = true) {
  const app = createApp({
    secret: "test-secret-test-secret-test-secret",
    dataDir: undefined as never,
  } as never);
  await seedDemo(app);
  if (seed) await seedDemoF4a(app);
  return app;
}
const get = (app: any, path: string, a: any = learner) =>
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
const post = (app: any, path: string, body: any = {}, a: any = learner) =>
  handleBff(
    app,
    {
      method: "POST",
      path: "/api/poe/v1" + path,
      query: new URLSearchParams(),
      readJson: async () => body,
    },
    a,
  );

test("dashboard reports coverage, trend, radar and activity from real evidence", async () => {
  const app = await boot();
  const r = await get(app, "/learner/dashboard");
  assert.equal(r.status, 200);
  const d: any = r.body;
  assert.ok(d.coverage.total >= 4);
  assert.ok(d.coverage.series.length >= 8);
  assert.ok(d.radar.length >= 2);
  assert.equal(d.momentum.last14.length, 14);
});

test("dashboard works for a learner with nothing yet", async () => {
  const app = await boot(false);
  const d: any = (await get(app, "/learner/dashboard")).body;
  assert.equal(d.coverage.covered, 0);
  assert.equal(d.goal.goal ?? null, null);
});

test("staff cannot open the learner dashboard", async () => {
  const app = await boot();
  const r = await get(app, "/learner/dashboard", assessor);
  assert.ok([403, 404].includes(r.status));
});

test("calendar returns marks for the requested month and rejects a bad month", async () => {
  const app = await boot();
  const month = new Date().toISOString().slice(0, 7);
  const ok: any = await get(app, `/learner/calendar?month=${month}`);
  assert.equal(ok.status, 200);
  assert.ok(Array.isArray(ok.body.marks));
  const bad: any = await get(app, "/learner/calendar?month=banana");
  assert.equal(bad.status, 200);
  assert.equal(bad.body.month, new Date().toISOString().slice(0, 7));
});

test("results list one row per criterion and stay provisional until verified", async () => {
  const app = await boot();
  const r: any = (await get(app, "/learner/results")).body;
  assert.ok(r.units.length >= 2);
  assert.equal(r.provisional, true);
  const rows: any = (await get(app, "/learner/results/rows")).body;
  assert.ok(rows.rows.length >= 4);
});

test("timeline pages newest first and filters by kind", async () => {
  const app = await boot();
  const t: any = (await get(app, "/learner/timeline?limit=5")).body;
  assert.ok(t.items.length <= 5 && t.items.length > 0);
  const times = t.items.map((e: any) => e.at);
  assert.deepEqual([...times].sort().reverse(), times);
  const f: any = (await get(app, "/learner/timeline?kind=evidence_added")).body;
  assert.ok(f.items.every((e: any) => e.kind === "evidence_added"));
});

test("skills flags criteria with missing or thin evidence", async () => {
  const app = await boot();
  const s: any = (await get(app, "/learner/skills")).body;
  assert.ok(s.units.length >= 2);
  assert.ok(Array.isArray(s.recommended));
});

test("achievements are earned from real activity and never invented", async () => {
  const app = await boot();
  const a: any = (await get(app, "/learner/achievements")).body;
  const byId = Object.fromEntries(a.badges.map((b: any) => [b.id, b]));
  assert.equal(byId.first_evidence.earned, true);
  assert.equal(byId.verified.earned, false);
  const fresh: any = (await get(await boot(false), "/learner/achievements")).body;
  assert.equal(fresh.badges.find((b: any) => b.id === "ten_evidence").earned, false);
  assert.ok(a.earned > fresh.earned);
});

test("a weekly goal can be set, is private and is range checked", async () => {
  const app = await boot(false);
  const bad = await post(app, "/learner/goals", { perWeek: 0 });
  assert.ok(bad.status >= 400 && bad.status < 500);
  const ok = await post(app, "/learner/goals", { perWeek: 4 });
  assert.equal(ok.status, 200);
  const g: any = (await get(app, "/learner/goals")).body;
  assert.equal(g.goal.perWeek, 4);
  const o: any = await get(app, "/learner/goals", other);
  assert.notEqual(o.body?.goal?.perWeek, 4);
});

test("error responses stay plain and never leak internals", async () => {
  const app = await boot();
  const r: any = await post(app, "/learner/goals", { perWeek: 99 });
  assert.ok(r.status >= 400);
  assert.ok(!/POE-|stack|at \w+\.\w+ \(/i.test(JSON.stringify(r.body)));
});
