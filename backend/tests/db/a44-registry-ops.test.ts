// A44 — real-Postgres checks for the flows that need no course fixture: extension lifecycle, error grouping, sandbox keys, policies, grading scales, notification templates, mobile devices and wipe, privacy-safe counters. Run with `npm run test:db` where the Prisma query engine is available (it could not be downloaded in the build sandbox).
import assert from "node:assert/strict";
import { dbTest, useDb, resetDb } from "../helpers/db.js";
import * as plugins from "../../src/lib/plugin-architecture-service.js";
import * as perms from "../../src/lib/extension-permission-model-service.js";
import * as review from "../../src/lib/extension-security-review-service.js";
import * as install from "../../src/lib/extension-installation-approval-service.js";
import * as removal from "../../src/lib/extension-removal-workflows-service.js";
import * as errors from "../../src/lib/error-monitoring-service.js";
import * as sandbox from "../../src/lib/integration-sandbox-service.js";
import * as policies from "../../src/lib/configurable-learning-policies-service.js";
import * as scales from "../../src/lib/configurable-grading-scales-service.js";
import * as security from "../../src/lib/mobile-security-controls-service.js";
import * as local from "../../src/lib/local-data-protection-service.js";
import * as analytics from "../../src/lib/mobile-usage-analytics-service.js";

const prisma = await useDb();
const admin = { id: "a44-admin", role: "SUPER_ADMIN" } as never;
const admin2 = { id: "a44-admin-2", role: "ICT_ADMIN" } as never;
const learner = { id: "a44-learner", role: "STUDENT" } as never;
const manifest = {
  key: "demo-ext",
  name: "Demo extension",
  version: "1.0.0",
  description: "Shows a widget on the dashboard.",
  author: "MEASUR",
  hooks: ["dashboard.widget"],
  permissions: ["read:courses"],
};

dbTest(
  "an extension goes register > review > approve (by someone else) > install > hook dispatch > remove",
  async () => {
    await resetDb(prisma);
    plugins.clearHandlers();
    await plugins.register(admin, manifest as never);
    await assert.rejects(() => install.install(admin, "demo-ext"), /can't be installed/);
    const r = await review.run(admin, "demo-ext");
    assert.equal(r.verdict, "approve");
    await install.approve(admin2, "demo-ext");
    await perms.grant(admin, "demo-ext", ["read:courses"]);
    await install.install(admin, "demo-ext");
    plugins.registerHandler("demo-ext", "dashboard.widget", () => "hello");
    const d = await plugins.dispatch("dashboard.widget", {});
    assert.equal(d.called, 1);
    assert.equal(d.results[0].value, "hello");
    await assert.rejects(
      () => removal.remove(admin, "demo-ext", "wrong", "no longer needed"),
      /Type the extension key/,
    );
    await removal.remove(admin, "demo-ext", "demo-ext", "no longer needed");
    assert.equal(
      (await prisma.a44Extension.findUniqueOrThrow({ where: { key: "demo-ext" } })).status,
      "removed",
    );
    assert.ok((await prisma.a44ExtensionEvent.count({ where: { extensionKey: "demo-ext" } })) >= 6);
  },
);
dbTest("errors with the same shape group together and a resolved one reopens", async () => {
  await resetDb(prisma);
  const mk = (n: number) =>
    Object.assign(new Error(`User ${n} not found`), { stack: "Error\n    at find (src/a.ts:1:1)" });
  const a = await errors.capture(mk(1), "GET /x");
  const b = await errors.capture(mk(2), "GET /x");
  assert.equal(a, b);
  const g = await prisma.a44ErrorEvent.findUniqueOrThrow({ where: { fingerprint: a! } });
  assert.equal(g.count, 2);
  await errors.setStatus(admin, g.id, "resolved");
  await errors.capture(mk(3), "GET /x");
  assert.equal(
    (await prisma.a44ErrorEvent.findUniqueOrThrow({ where: { id: g.id } })).status,
    "open",
  );
});
dbTest("a sandbox key works once created, is stored hashed, and stops after revoke", async () => {
  await resetDb(prisma);
  const s = await sandbox.create(admin, { name: "Partner test", students: 3, courses: 1 });
  assert.match(s.apiKey, /^sbx_[a-f0-9]{40}$/);
  const row = await prisma.a44Sandbox.findUniqueOrThrow({ where: { id: s.id } });
  assert.notEqual(row.keyHash, s.apiKey);
  const data = (await sandbox.data(s.apiKey)) as { students: unknown[] };
  assert.equal(data.students.length, 3);
  await sandbox.revoke(admin, s.id);
  await assert.rejects(() => sandbox.data(s.apiKey), /invalid, revoked or expired/);
});
dbTest("the most specific learning policy wins; grading scales convert scores", async () => {
  await resetDb(prisma);
  await policies.set(admin, "pass_mark_pct", 45, "global");
  await policies.set(admin, "pass_mark_pct", 55, "programme", "prog-1");
  assert.deepEqual(await policies.effective("pass_mark_pct", { programmeId: "prog-1" }), {
    key: "pass_mark_pct",
    value: 55,
    source: "programme",
  });
  assert.equal((await policies.effective("pass_mark_pct", {})).value, 45);
  await assert.rejects(() => policies.set(admin, "pass_mark_pct", 500, "global"), /Maximum/);
  assert.equal((await scales.convert(72)).grade, "A");
  await scales.define(
    admin,
    "Pass-Fail",
    [
      { min: 0, max: 49, grade: "F" },
      { min: 50, max: 100, grade: "P" },
    ],
    50,
    true,
  );
  assert.equal((await scales.convert(72)).grade, "P");
});
dbTest(
  "a risky device is blocked, can be signed out, and a wipe request is confirmed by the phone",
  async () => {
    await resetDb(prisma);
    const ok = await security.register(learner, {
      deviceId: "device-0001",
      platform: "android",
      flags: [],
    });
    assert.notEqual(ok.action, "block");
    const bad = await security.register(learner, {
      deviceId: "device-0002",
      platform: "android",
      flags: ["app_tampered"],
    });
    assert.equal(bad.action, "block");
    await local.requestWipe(learner, "device-0001");
    assert.equal((await local.wipeCheck(learner, "device-0001")).wipe, true);
    await local.confirmWipe(learner, "device-0001");
    assert.equal((await local.wipeCheck(learner, "device-0001")).wipe, false);
    await security.signOutDevice(learner, "device-0001");
    await assert.rejects(
      () => security.register(learner, { deviceId: "device-0001", platform: "android" }),
      /signed out/,
    );
  },
);
dbTest("analytics store counters only and hide small cells", async () => {
  await resetDb(prisma);
  for (let i = 0; i < 6; i++) await analytics.track("app_open", "android", "home");
  await analytics.track("search", "web", "all");
  assert.equal((await analytics.track("app_open", "web", "all", { dnt: "1" })).recorded, false);
  const r = await analytics.report(admin, 7);
  assert.ok(r.rows.some((x) => x.event === "app_open" && x.count === 6));
  assert.ok(!r.rows.some((x) => x.event === "search"));
  assert.equal(r.hiddenCells, 1);
});
