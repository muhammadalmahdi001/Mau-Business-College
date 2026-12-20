import { test } from "node:test";
import assert from "node:assert/strict";
import { ALL_SPECS, FEATURES } from "../../src/backend/bff/f5/registry";
import { SCREENS } from "../../src/backend/bff/f5/screens";
import { ACTORS, boot, runAll } from "./support";
import { readFileSync } from "node:fs";

const register = readFileSync(new URL("../../F1-FEATURE-STATUS.csv", import.meta.url), "utf8");

test("F5 defines at least the 279 features that were left, once each (F11 adds more)", () => {
  assert.ok(ALL_SPECS.length >= 279);
  assert.equal(FEATURES.size, ALL_SPECS.length);
  const left = register.split("\n").filter((l) => /Remaining/.test(l) && !/,F[34] done/.test(l));
  assert.ok(left.length >= 279 || left.length === 0, "the register lists the remaining rows");
});

test("every feature sits on a real screen and group, has a plain title and purpose, and names a role", () => {
  const groups = new Map(SCREENS.map((s) => [s.id, new Set(s.groups.map((g) => g.id))]));
  for (const f of ALL_SPECS) {
    assert.ok(groups.get(f.screen)?.has(f.group), `${f.code}: ${f.screen}/${f.group}`);
    assert.ok(f.title.length >= 8 && f.title.length <= 70, `${f.code} title length`);
    assert.ok(f.purpose.length >= 30 && f.purpose.length <= 260, `${f.code} purpose length`);
    assert.ok(f.personas.length > 0, `${f.code} has no role`);
    const ids = f.fields.map((x) => x.id);
    assert.equal(new Set(ids).size, ids.length, `${f.code} repeats a field id`);
  }
});

test("every screen group is used and every field has a label a person can read", () => {
  for (const s of SCREENS)
    for (const g of s.groups)
      assert.ok(
        ALL_SPECS.some((f) => f.screen === s.id && f.group === g.id),
        `${s.id}/${g.id} is empty`,
      );
  for (const f of ALL_SPECS)
    for (const field of f.fields) {
      assert.ok(field.label.length >= 3, `${f.code}.${field.id} label`);
      assert.doesNotMatch(
        field.label,
        /Id$|_/,
        `${f.code}.${field.id} label looks technical: ${field.label}`,
      );
    }
});

test("all F5 features run through the server with their sample values and answer in plain words", async () => {
  const app = await boot();
  const results = await runAll(app);
  assert.equal(results.length, ALL_SPECS.length);
  const failures: string[] = [];
  for (const r of results) {
    const f = FEATURES.get(r.code)!;
    if (r.status === 200) {
      assert.ok(r.headline && r.headline.length > 0, `${r.code} has no headline`);
      assert.ok(["success", "warning", "danger", "neutral"].includes(r.tone!), `${r.code} tone`);
    } else if (f.expect === "refuse") {
      assert.ok(
        r.status >= 400 && r.status < 500,
        `${r.code} should refuse politely, got ${r.status}`,
      );
      assert.ok(String(r.error).includes('"why"'), `${r.code} refusal has no reason`);
    } else failures.push(`${r.code}: ${r.status} ${r.error}`);
  }
  assert.deepEqual(failures, []);
  const refused = results.filter((r) => r.status !== 200).length;
  assert.ok(refused <= 15, `only deliberate refusals are allowed (${refused})`);
});

test("every run is written to the history with who ran it and when", async () => {
  const app = await boot();
  const results = await runAll(app);
  const runs = app.store.list("f5.run").map((r: any) => r.doc);
  assert.equal(
    runs.length,
    results.length + 1 - 0,
    "one history row per run, plus the tool set-up",
  );
  for (const r of runs.slice(0, 20)) {
    assert.match(r.id, /^RUN-\d+$/);
    assert.ok(r.by && r.at && r.code);
  }
  assert.ok(
    runs.some((r: any) => r.tone === "danger"),
    "refusals are kept too",
  );
});

test("the services decide who may run a feature, not the screen", async () => {
  const app = await boot();
  const { post } = await import("./support");
  const learnerTryingStaffTask = await post(
    app,
    "/f5/run/POE-ASSR-001",
    { values: {} },
    ACTORS.learner,
  );
  assert.equal(learnerTryingStaffTask.status, 403);
  const assessorTryingCoordinatorTask = await post(
    app,
    "/f5/run/POE-ASSR-001",
    { values: {} },
    ACTORS.assessor,
  );
  assert.equal(assessorTryingCoordinatorTask.status, 403);
  const unknown = await post(app, "/f5/run/POE-NOPE-001", { values: {} }, ACTORS.coordinator);
  assert.equal(unknown.status, 404);
});

test("missing or wrong answers are named in one plain sentence before any rule runs", async () => {
  const app = await boot();
  const { post } = await import("./support");
  const r = await post(
    app,
    "/f5/run/POE-ASSR-001",
    { values: { portfolioId: "P-NONE" } },
    ACTORS.coordinator,
  );
  assert.equal(r.status, 422);
  assert.match(JSON.stringify(r.body.error), /Assessor is needed/);
  const bad = await post(
    app,
    "/f5/run/POE-CONT-014",
    { values: { thresholdPct: "many", sessions: [] } },
    ACTORS.trainer,
  );
  assert.equal(bad.status, 422);
  assert.match(JSON.stringify(bad.body.error), /must be a number/);
});
