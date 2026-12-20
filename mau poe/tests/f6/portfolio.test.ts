import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../src/backend/runtime/app";
import { seedDemo } from "../../src/backend/runtime/demo-seed";
import { seedDemoF4a } from "../../src/backend/runtime/demo-seed-f4a";
import { handleBff } from "../../src/backend/bff";
import { en } from "../../src/frontend/app/i18n/en";
import { sw } from "../../src/frontend/app/i18n/sw";

const learner = { id: "L1", roles: ["student"] } as never;
const other = { id: "L2", roles: ["student"] } as never;
async function boot() {
  const app = createApp({
    secret: "test-secret-test-secret-test-secret",
    dataDir: undefined as never,
  } as never);
  await seedDemo(app);
  await seedDemoF4a(app);
  return app;
}
const call = (app: any, method: string, path: string, body: any = null, a: any = learner) =>
  handleBff(
    app,
    {
      method,
      path: "/api/poe/v1" + path.split("?")[0],
      query: new URLSearchParams(path.split("?")[1] ?? ""),
      readJson: async () => body,
    },
    a,
  );

test("F6 portfolio overview reports state, per-criterion evidence, blockers and next step from real data", async () => {
  const app = await boot();
  const r: any = await call(app, "GET", "/portfolio/overview");
  assert.equal(r.status, 200);
  const d = r.body;
  assert.ok(d.portfolio.id && d.portfolio.state);
  assert.ok(d.units.length >= 1);
  const crit = d.units.flatMap((u: any) => u.criteria);
  assert.ok(crit.length >= 1);
  assert.equal(d.totals.criteria, crit.length);
  assert.ok(d.totals.covered <= d.totals.criteria);
  for (const k of crit) assert.ok(Array.isArray(k.evidence));
  assert.ok(
    [
      "add_evidence",
      "fix_returned",
      "sign_declaration",
      "submit",
      "wait_review",
      "verified",
      "review_status",
    ].includes(d.next),
  );
  assert.equal(typeof d.canSubmit, "boolean");
  assert.ok(Array.isArray(d.history) && Array.isArray(d.receipts));
});

test("F6 a learner only ever sees their own portfolio overview", async () => {
  const app = await boot();
  const a: any = (await call(app, "GET", "/portfolio/overview")).body;
  const b: any = (await call(app, "GET", "/portfolio/overview", null, other)).body;
  assert.equal(b.portfolio, null, "a learner with no portfolio gets an empty state, not an error");
  assert.ok(a.portfolio.id);
});

test("F6 criteria can be added and removed on existing evidence, repeats are harmless, and others cannot change it", async () => {
  const app = await boot();
  const list: any = (await call(app, "GET", "/portfolio")).body;
  const ev = list.items[0];
  assert.ok(ev, "demo learner has evidence");
  const picker: any = (await call(app, "GET", "/criteria")).body;
  const ids: string[] = picker.units.flatMap((u: any) => u.criteria.map((k: any) => k.id));
  assert.ok(ids.length >= 2);
  const before: any = (await call(app, "GET", `/evidence/${ev.id}`)).body;
  const had: string[] = before.criteria.map((k: any) => k.id);
  const target = ids.find((x) => !had.includes(x));
  if (target) {
    const add: any = await call(app, "POST", `/evidence/${ev.id}/criteria`, {
      criterionIds: [target],
    });
    assert.equal(add.status, 200);
    assert.ok(add.body.criteria.some((k: any) => k.id === target));
    const again: any = await call(app, "POST", `/evidence/${ev.id}/criteria`, {
      criterionIds: [target],
    });
    assert.equal(again.status, 200, "repeat add must not fail");
    const rm: any = await call(app, "POST", `/evidence/${ev.id}/criteria`, { removeIds: [target] });
    assert.equal(rm.status, 200);
    assert.ok(!rm.body.criteria.some((k: any) => k.id === target));
  }
  const denied: any = await call(
    app,
    "POST",
    `/evidence/${ev.id}/criteria`,
    { criterionIds: ids.slice(0, 1) },
    other,
  );
  assert.ok(denied.status >= 400, "another learner cannot edit this evidence");
});

test("F6 every F6 string has a Kiswahili version and keeps its placeholders", () => {
  const keys = Object.keys(en).filter(
    (k) => /^(pf|vr|cv|srch)\./.test(k) || k.startsWith("wp.dates."),
  );
  assert.ok(keys.length > 80);
  for (const k of keys) {
    const s = (sw as Record<string, string>)[k];
    assert.ok(s, `missing Kiswahili for ${k}`);
    const ph = (x: string) => (x.match(/\{\w+\}/g) ?? []).sort().join(",");
    assert.equal(ph(s), ph((en as Record<string, string>)[k]), `placeholders differ for ${k}`);
  }
});
