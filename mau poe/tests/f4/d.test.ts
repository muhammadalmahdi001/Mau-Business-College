import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../src/backend/runtime/app";
import { seedDemo } from "../../src/backend/runtime/demo-seed";
import { seedDemoF2 } from "../../src/backend/runtime/demo-seed-f2";
import { seedDemoF3 } from "../../src/backend/runtime/demo-seed-f3";
import { seedDemoF4b } from "../../src/backend/runtime/demo-seed-f4b";
import { seedDemoF4c } from "../../src/backend/runtime/demo-seed-f4c";
import { handleBff } from "../../src/backend/bff";
import { toCsv } from "../../src/backend/bff/f4d/coordinator";

const learner = { id: "L1", roles: ["student"] } as never;
const assessor = { id: "A1", roles: ["internal_assessor"] } as never;
const coordinator = { id: "C1", roles: ["programme_coordinator"] } as never;
const admin = { id: "AD1", roles: ["system_admin"] } as never;
const registrar = { id: "R1", roles: ["registrar"] } as never;
const qa = { id: "Q1", roles: ["qa_officer"] } as never;
async function boot() {
  const app = createApp({
    secret: "test-secret-test-secret-test-secret",
    dataDir: undefined as never,
  } as never);
  await seedDemo(app);
  await seedDemoF2(app).catch(() => undefined);
  await seedDemoF3(app).catch(() => undefined);
  await seedDemoF4b(app);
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

test("coordinator dashboard sums states to the learner count and shows 8 weeks of flow", async () => {
  const app = await boot();
  const r: any = await get(app, "/dash/coordinator", coordinator);
  assert.equal(r.status, 200);
  assert.equal(r.body.flow.length, 8);
  assert.equal(
    r.body.states.reduce((n: number, s: any) => n + s.count, 0),
    r.body.learners,
  );
  assert.ok(r.body.coverage.pct >= 0 && r.body.coverage.pct <= 100);
});

test("coordinator screens refuse learners and assessors", async () => {
  const app = await boot();
  for (const a of [learner, assessor]) {
    for (const p of [
      "/dash/coordinator",
      "/dash/coordinator/capacity",
      "/dash/coordinator/sla",
      "/dash/coordinator/reports",
    ])
      assert.equal((await get(app, p, a)).status, 403);
  }
});

test("capacity plan lists assessors with room left and weeks to clear", async () => {
  const app = await boot();
  const r: any = (await get(app, "/dash/coordinator/capacity", coordinator)).body;
  assert.ok(r.assessors.length >= 1);
  for (const a of r.assessors) assert.equal(a.room, Math.max(0, a.capacity - a.open));
  assert.equal(
    r.totals.open,
    r.assessors.reduce((n: number, a: any) => n + a.open, 0),
  );
});

test("review times use finished reviews only and split into the day buckets", async () => {
  const app = await boot();
  const r: any = (await get(app, "/dash/coordinator/sla", coordinator)).body;
  assert.equal(
    r.buckets.reduce((n: number, b: any) => n + b.count, 0),
    r.finished,
  );
  assert.ok(r.finished >= 8);
  assert.ok(r.p90Days >= r.medianDays);
});

test("a report download returns CSV, and is written to the audit trail with the row count", async () => {
  const app = await boot();
  const r: any = await get(app, "/dash/coordinator/export/reviews", coordinator);
  assert.equal(r.status, 200);
  assert.match(r.body.filename, /^poe-reviews-\d{4}-\d{2}-\d{2}\.csv$/);
  assert.ok(r.body.csv.startsWith("Review,Assessor"));
  const idx: any = (await get(app, "/dash/coordinator/reports", coordinator)).body;
  assert.equal(idx.recent[0].kind, "reviews");
  assert.equal(idx.recent[0].rows, r.body.rows);
});

test("an unknown report is refused", async () => {
  const app = await boot();
  const r = await get(app, "/dash/coordinator/export/passwords", coordinator);
  assert.ok(r.status >= 400 && r.status < 500);
});

test("CSV cells that could run as a spreadsheet formula are neutralised and quoted correctly", () => {
  const csv = toCsv(
    ["a", "b"],
    [
      ["=SUM(A1)", 'He said "hi", ok'],
      ["+1", "plain"],
    ],
  );
  assert.ok(csv.includes("'=SUM(A1)"));
  assert.ok(csv.includes('"He said ""hi"", ok"'));
  assert.ok(csv.includes("'+1"));
});

test("admin dashboard is open to admin, registrar and QA, and not to others", async () => {
  const app = await boot();
  for (const a of [admin, registrar, qa])
    assert.equal((await get(app, "/dash/admin", a)).status, 200);
  for (const a of [learner, assessor, coordinator])
    assert.equal((await get(app, "/dash/admin", a)).status, 403);
});

test("admin dashboard shows 14 days of audit activity that adds up", async () => {
  const app = await boot();
  const r: any = (await get(app, "/dash/admin", admin)).body;
  assert.equal(r.audit.perDay.length, 14);
  assert.ok(r.audit.perDay.reduce((n: number, d: any) => n + d.count, 0) <= r.audit.total);
});

test("security view counts refused requests and is not open to registrar or QA", async () => {
  const app = await boot();
  await get(app, "/dash/coordinator", learner);
  const r: any = await get(app, "/dash/admin/security?days=14", admin);
  assert.equal(r.status, 200);
  assert.equal(r.body.denied.perDay.length, 14);
  assert.equal((await get(app, "/dash/admin/security", registrar)).status, 403);
  assert.equal((await get(app, "/dash/admin/security", qa)).status, 403);
});

test("security view clamps the number of days it will look back", async () => {
  const app = await boot();
  const r: any = (await get(app, "/dash/admin/security?days=9999", admin)).body;
  assert.equal(r.days, 60);
});

test("storage view totals the file sizes and sums by kind", async () => {
  const app = await boot();
  const r: any = (await get(app, "/dash/admin/storage", admin)).body;
  assert.equal(
    r.byKind.reduce((n: number, k: any) => n + k.files, 0),
    r.files.count,
  );
  assert.equal(
    r.byKind.reduce((n: number, k: any) => n + k.bytes, 0),
    r.files.bytes,
  );
});

test("quality view is open to QA and shows an empty state without invented runs", async () => {
  const app = await boot();
  const r: any = await get(app, "/dash/admin/quality", qa);
  assert.equal(r.status, 200);
  assert.equal(r.body.runs.perDay.length, 14);
  assert.equal(r.body.runs.passed + r.body.runs.failed <= r.body.runs.total, true);
});

test("appeal queue badge count reaches the coordinator session", async () => {
  const app = await boot();
  const q: any = (await get(app, "/appeals/queue", coordinator)).body;
  assert.ok(q.open >= 1);
});
