import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../src/backend/runtime/app";
import { seedDemo } from "../../src/backend/runtime/demo-seed";
import { seedDemoF4a } from "../../src/backend/runtime/demo-seed-f4a";
import { handleBff } from "../../src/backend/bff";
import { navigationFor } from "../../src/backend/bff/personas";
import { SERVICES_BY_CODE } from "../../src/backend/services";
import { PANELS } from "../../src/frontend/b5/panels/specs/registry";
import { en } from "../../src/frontend/app/i18n/en";
import { sw } from "../../src/frontend/app/i18n/sw";

async function boot() {
  const app = createApp({
    secret: "test-secret-test-secret-test-secret",
    dataDir: undefined as never,
  } as never);
  await seedDemo(app);
  await seedDemoF4a(app);
  return app;
}
const catalog = async (app: any, roles: string[]) =>
  (
    (await handleBff(
      app,
      {
        method: "GET",
        path: "/api/poe/v1/console/catalog",
        query: new URLSearchParams(),
        readJson: async () => null,
      },
      { id: "U9", roles } as never,
    )) as any
  ).body;

test("F7 Console catalog lists only what the role may run, and learners are not staff", async () => {
  const app = await boot();
  const learner = await catalog(app, ["student"]);
  assert.equal(learner.staff, false);
  const coord = await catalog(app, ["programme_coordinator"]);
  assert.equal(coord.staff, true);
  const codes = new Set(coord.services.map((s: any) => s.code));
  assert.ok(codes.has("POE-ADM-003"), "coordinator may configure templates");
  assert.ok(!codes.has("POE-ADM-009"), "sampling rules are not for a coordinator");
  const admin = await catalog(app, ["system_admin"]);
  const ac = new Set(admin.services.map((x: any) => x.code));
  assert.ok(ac.has("POE-OPS-011"), "system admin may monitor integrations");
  assert.ok(
    !codes.has("POE-OPS-011") ||
      SERVICES_BY_CODE["POE-OPS-011"].meta.roles === "any" ||
      (SERVICES_BY_CODE["POE-OPS-011"].meta.roles as string[]).includes("programme_coordinator"),
  );
});

test("F7 every Console panel is wired to a service that exists", () => {
  const missing = PANELS.filter((p) => !SERVICES_BY_CODE[p.code]).map((p) => p.code);
  assert.deepEqual(missing, [], `panels with no service: ${missing.join(", ")}`);
});

test("F7 staff personas get a Console entry and learners do not", () => {
  for (const p of ["trainer", "assessor", "verifier", "coordinator", "admin"] as const)
    assert.ok(
      navigationFor(p).some((n) => n.id === "console" && n.route === "/tools"),
      p,
    );
  assert.ok(!navigationFor("learner").some((n) => n.id === "console"));
});

test("F7 strings exist in Kiswahili with the same placeholders", () => {
  const keys = Object.keys(en).filter((k) => /^(cn\.|nav7\.)/.test(k));
  assert.ok(keys.length >= 10);
  for (const k of keys) {
    const s = (sw as Record<string, string>)[k];
    assert.ok(s, `missing ${k}`);
    const ph = (x: string) => (x.match(/\{\w+\}/g) ?? []).sort().join(",");
    assert.equal(ph(s), ph((en as Record<string, string>)[k]));
  }
});

test("F7 raising the batch marker keeps every earlier navigation item (guards against a batch missing from the order list)", () => {
  for (const p of ["learner", "trainer", "assessor", "verifier", "coordinator", "admin"] as const) {
    const ids = navigationFor(p).map((n) => n.id);
    assert.ok(ids.length >= 4, `${p} lost its navigation: ${ids.join(",")}`);
  }
  assert.ok(navigationFor("learner").some((n) => n.id === "portfolio"));
});
