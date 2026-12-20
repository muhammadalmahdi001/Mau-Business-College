import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ADMIN,
  QA,
  QA2,
  COORD,
  SYSADMIN,
  VERIFIER,
  boot,
  bff,
  goLive,
  makeClock,
  who,
} from "./helpers";
import { STARTERS, diffContent } from "../../src/backend/platform/settings/kinds";
import { SettingsError } from "../../src/backend/platform/settings/types";

const rejects = async (fn: () => Promise<unknown> | unknown, code: string, re?: RegExp) => {
  try {
    await fn();
  } catch (e: any) {
    assert.ok(
      e instanceof SettingsError,
      `expected SettingsError, got ${e?.constructor?.name}: ${e?.message}`,
    );
    assert.equal(e.code, code, e.message);
    if (re) assert.match(e.message, re);
    return e;
  }
  assert.fail(`expected ${code}`);
};

test("a new setting starts as a draft that passes its rule service, and nothing is live yet", async () => {
  const app = await boot();
  const v = app.settings.create(QA, { kind: "sampling_rule", name: "Sampling policy" });
  assert.equal(v.status, "draft");
  assert.equal(v.version, 1);
  assert.equal(app.settings.resolve("sampling_rule"), null);
  const checked = await app.settings.check(QA, v.id);
  assert.equal(checked.validation?.valid, true);
  assert.equal(checked.validation?.service, "POE-ADM-009");
});

test("every starter content passes the real rule service for its kind", async () => {
  const app = await boot();
  for (const kind of Object.keys(STARTERS) as Array<keyof typeof STARTERS>) {
    const who_ = kind === "sampling_rule" || kind === "evidence_checklist" ? QA : COORD;
    const v = app.settings.create(who_, { kind, scope: "S", name: `Starter ${kind}` });
    const c = await app.settings.check(who_, v.id);
    assert.equal(c.validation?.valid, true, `${kind}: ${c.validation?.problems.join("; ")}`);
  }
});

test("invalid content is refused at submit with the service's own problems and stays a draft", async () => {
  const app = await boot();
  const bad = { ...STARTERS.sampling_rule, reproducibleSeed: false, stratifyBy: ["unit"] };
  const v = app.settings.create(QA, { kind: "sampling_rule", name: "Bad rule", content: bad });
  const e = await rejects(() => app.settings.submit(QA, v.id), "INVALID");
  assert.ok(
    e.problems!.some((p: string) => /seeded/.test(p)) &&
      e.problems!.some((p: string) => /stratified/.test(p)),
  );
  assert.equal(app.settings.getVersion(v.id).status, "draft");
  assert.equal(app.settings.getVersion(v.id).validation?.valid, false);
});

test("four eyes: the author, an editor and the submitter can never approve; another approver can", async () => {
  const app = await boot();
  const v = app.settings.create(QA, { kind: "sampling_rule", name: "Policy" });
  app.settings.update(ADMIN, v.id, { changeNote: "edited by the admin" }).editors;
  await app.settings.submit(QA, v.id);
  await rejects(() => app.settings.approve(QA, v.id), "FOUR_EYES");
  await rejects(() => app.settings.approve(ADMIN, v.id), "FOUR_EYES", /wrote, edited or submitted/);
  await rejects(() => app.settings.reject(QA, v.id, "not good enough"), "FOUR_EYES");
  const done = await app.settings.approve(QA2, v.id);
  assert.equal(done.status, "active");
  assert.equal(done.decidedBy, "qa2");
});

test("role rules: editors need an edit role, approvers an approve role, verifiers may edit sampling but not approve it", async () => {
  const app = await boot();
  await rejects(
    () => app.settings.create(who("t1", "trainer"), { kind: "sampling_rule", name: "No" }),
    "FORBIDDEN",
  );
  await rejects(
    () =>
      app.settings.create(COORD, {
        kind: "sampling_rule",
        name: "Coordinators do not own sampling",
      }),
    "FORBIDDEN",
  );
  const v = app.settings.create(VERIFIER, { kind: "sampling_rule", name: "Verifier draft" });
  await app.settings.submit(VERIFIER, v.id);
  await rejects(() => app.settings.approve(who("ver2", "internal_verifier"), v.id), "FORBIDDEN");
  await rejects(() => app.settings.approve(SYSADMIN, v.id), "FORBIDDEN");
  assert.equal((await app.settings.approve(ADMIN, v.id)).status, "active");
});

test("a machine key can never approve, even with an approver role", async () => {
  const app = await boot();
  const v = app.settings.create(QA, { kind: "sampling_rule", name: "Policy" });
  await app.settings.submit(QA, v.id);
  await rejects(
    () => app.settings.approve({ id: "svc:portal", roles: ["qa_officer"] }, v.id),
    "FORBIDDEN",
    /machine key/,
  );
});

test("approval makes the version live at once and a later version replaces it, keeping history", async () => {
  const app = await boot();
  const v1 = await goLive(
    app,
    "sampling_rule",
    "*",
    { ...STARTERS.sampling_rule, baseRatePct: 20 },
    QA,
    ADMIN,
  );
  assert.equal(app.settings.resolve<any>("sampling_rule")!.content.baseRatePct, 20);
  const d2 = app.settings.newDraft(QA, "sampling_rule:default");
  app.settings.update(QA, d2.id, { content: { ...STARTERS.sampling_rule, baseRatePct: 35 } });
  await app.settings.submit(QA, d2.id);
  await app.settings.approve(ADMIN, d2.id);
  const live = app.settings.resolve<any>("sampling_rule")!;
  assert.equal(live.version, 2);
  assert.equal(live.content.baseRatePct, 35);
  const versions = app.settings.versionsOf("sampling_rule:default");
  assert.deepEqual(
    versions.map((v) => [v.version, v.status]),
    [
      [2, "active"],
      [1, "superseded"],
    ],
  );
  assert.equal(versions[1].supersededBy, "sampling_rule:default@2");
  assert.equal(v1, "sampling_rule:default@1");
});

test("effective dates: an approved version waits for its date, then replaces the live one without a restart", async () => {
  const clk = makeClock();
  const app = await boot({ clock: clk.clock });
  await goLive(
    app,
    "sampling_rule",
    "*",
    { ...STARTERS.sampling_rule, baseRatePct: 20 },
    QA,
    ADMIN,
  );
  const d = app.settings.newDraft(QA, "sampling_rule:default");
  app.settings.update(QA, d.id, { content: { ...STARTERS.sampling_rule, baseRatePct: 40 } });
  await app.settings.submit(QA, d.id);
  const when = new Date(clk.clock().getTime() + 3 * 86_400_000).toISOString();
  const a = await app.settings.approve(ADMIN, d.id, { effectiveFrom: when });
  assert.equal(a.status, "approved");
  assert.equal(app.settings.resolve<any>("sampling_rule")!.content.baseRatePct, 20);
  clk.advance(2 * 86_400_000);
  assert.equal(
    app.settings.resolve<any>("sampling_rule")!.content.baseRatePct,
    20,
    "one day early",
  );
  clk.advance(86_400_000 + 1000);
  const live = app.settings.resolve<any>("sampling_rule")!;
  assert.equal(live.content.baseRatePct, 40);
  assert.equal(app.settings.getVersion(d.id).status, "active");
});

test("effective dates in the past are clamped to now and dates more than a year out are refused", async () => {
  const clk = makeClock();
  const app = await boot({ clock: clk.clock });
  const v = app.settings.create(QA, { kind: "sampling_rule", name: "Policy" });
  await app.settings.submit(QA, v.id);
  await rejects(
    () => app.settings.approve(ADMIN, v.id, { effectiveFrom: "2030-01-01T00:00:00Z" }),
    "INVALID",
    /more than a year/,
  );
  await rejects(
    () => app.settings.approve(ADMIN, v.id, { effectiveFrom: "next tuesday" }),
    "INVALID",
  );
  const a = await app.settings.approve(ADMIN, v.id, { effectiveFrom: "2020-01-01T00:00:00Z" });
  assert.equal(a.status, "active");
  assert.equal(a.effectiveFrom, clk.clock().toISOString());
});

test("only one version can be open at a time, and a live version cannot be edited", async () => {
  const app = await boot();
  const v1 = await goLive(app, "sampling_rule", "*", STARTERS.sampling_rule, QA, ADMIN);
  await rejects(
    () => app.settings.update(QA, v1, { changeNote: "sneaky" }),
    "STATE",
    /cannot be edited/,
  );
  const d = app.settings.newDraft(QA, "sampling_rule:default");
  await rejects(
    () => app.settings.newDraft(QA2, "sampling_rule:default"),
    "CONFLICT",
    /still draft/,
  );
  app.settings.withdraw(QA, d.id);
  assert.equal(app.settings.newDraft(QA2, "sampling_rule:default").version, 3);
});

test("rejection needs a reason, keeps the version in the history and lets the author start again from it", async () => {
  const app = await boot();
  const v = app.settings.create(QA, { kind: "sampling_rule", name: "Policy" });
  await app.settings.submit(QA, v.id);
  await rejects(() => app.settings.reject(ADMIN, v.id, "no"), "INVALID");
  const r = app.settings.reject(ADMIN, v.id, "Rate is too low for our policy");
  assert.equal(r.status, "rejected");
  assert.match(r.decisionNote!, /too low/);
  const d = app.settings.newDraft(QA, "sampling_rule:default", { fromVersion: 1 });
  assert.deepEqual(d.content, v.content);
  assert.equal(d.origin?.kind, "clone");
});

test("stale edits are refused instead of overwriting a newer draft", async () => {
  const app = await boot();
  const v = app.settings.create(QA, { kind: "sampling_rule", name: "Policy" });
  const rev = app.store.version("settings.versions", v.id);
  app.settings.update(QA, v.id, { changeNote: "first" }, rev);
  await rejects(
    () => app.settings.update(QA2, v.id, { changeNote: "second" }, rev),
    "CONFLICT",
    /reload/,
  );
});

test("restoring an older version opens a new version for approval; it does not switch anything on by itself", async () => {
  const app = await boot();
  await goLive(
    app,
    "sampling_rule",
    "*",
    { ...STARTERS.sampling_rule, baseRatePct: 20 },
    QA,
    ADMIN,
  );
  const d = app.settings.newDraft(QA, "sampling_rule:default");
  app.settings.update(QA, d.id, { content: { ...STARTERS.sampling_rule, baseRatePct: 50 } });
  await app.settings.submit(QA, d.id);
  await app.settings.approve(ADMIN, d.id);
  const r = await app.settings.rollback(
    QA,
    "sampling_rule:default",
    1,
    "the 50% rate overloaded verifiers",
  );
  assert.equal(r.status, "submitted");
  assert.equal(r.restoredFrom, "sampling_rule:default@1");
  assert.match(r.changeNote, /Restores version 1/);
  assert.equal(
    app.settings.resolve<any>("sampling_rule")!.content.baseRatePct,
    50,
    "still the old rate until someone approves",
  );
  await rejects(() => app.settings.approve(QA, r.id), "FOUR_EYES");
  await app.settings.approve(ADMIN, r.id);
  assert.equal(app.settings.resolve<any>("sampling_rule")!.content.baseRatePct, 20);
  await rejects(
    () => app.settings.rollback(QA, "sampling_rule:default", 3, "x"),
    "STATE",
    /already in force/,
  );
  await rejects(() => app.settings.rollback(QA, "sampling_rule:default", 9, "x"), "NOT_FOUND");
});

test("scoped settings fall back to the institution default and a programme value wins over it", async () => {
  const app = await boot();
  await goLive(
    app,
    "sampling_rule",
    "*",
    { ...STARTERS.sampling_rule, baseRatePct: 20 },
    QA,
    ADMIN,
    "Default",
  );
  await goLive(
    app,
    "sampling_rule",
    "PRG9",
    { ...STARTERS.sampling_rule, baseRatePct: 60 },
    QA,
    ADMIN,
    "Programme 9",
  );
  assert.equal(app.settings.resolve<any>("sampling_rule", "PRG9")!.content.baseRatePct, 60);
  assert.equal(app.settings.resolve<any>("sampling_rule", "PRG1")!.content.baseRatePct, 20);
  assert.equal(app.settings.resolve<any>("sampling_rule", "PRG1")!.scope, "*");
});

test("retiring a setting stops it applying, withdraws open versions and keeps the history", async () => {
  const app = await boot();
  await goLive(app, "sampling_rule", "*", STARTERS.sampling_rule, QA, ADMIN);
  const open = app.settings.newDraft(QA, "sampling_rule:default");
  await rejects(
    () => app.settings.retire(VERIFIER, "sampling_rule:default", "no longer needed"),
    "FORBIDDEN",
  );
  await rejects(() => app.settings.retire(ADMIN, "sampling_rule:default", "x"), "INVALID");
  app.settings.retire(ADMIN, "sampling_rule:default", "policy replaced by the new framework");
  assert.equal(app.settings.resolve("sampling_rule"), null);
  assert.equal(app.settings.getVersion(open.id).status, "withdrawn");
  assert.equal(app.settings.getVersion("sampling_rule:default@1").status, "superseded");
  await rejects(() => app.settings.newDraft(QA, "sampling_rule:default"), "STATE", /retired/);
});

test("the same scope cannot be created twice, names and scopes are checked", async () => {
  const app = await boot();
  app.settings.create(QA, { kind: "sampling_rule", name: "Policy" });
  await rejects(
    () => app.settings.create(QA, { kind: "sampling_rule", name: "Policy again" }),
    "CONFLICT",
  );
  await rejects(
    () => app.settings.create(QA, { kind: "sampling_rule", name: "ab", scope: "X" }),
    "INVALID",
    /name/,
  );
  await rejects(
    () =>
      app.settings.create(QA, { kind: "sampling_rule", name: "Valid name", scope: "has space" }),
    "INVALID",
    /scope/,
  );
  await rejects(
    () => app.settings.create(QA, { kind: "nope" as never, name: "Valid name" }),
    "INVALID",
  );
  await rejects(
    () =>
      app.settings.create(QA, {
        kind: "sampling_rule",
        name: "Valid name",
        scope: "P2",
        content: "text" as never,
      }),
    "INVALID",
    /object/,
  );
});

test("numbers that arrive as text from a form are stored as numbers, so equal settings hash equal", async () => {
  const app = await boot();
  const a = app.settings.create(QA, {
    kind: "sampling_rule",
    scope: "A",
    name: "Rule A",
    content: { ...STARTERS.sampling_rule, baseRatePct: "25", maxRatePct: "80" },
  });
  const b = app.settings.create(QA, {
    kind: "sampling_rule",
    scope: "B",
    name: "Rule B",
    content: { ...STARTERS.sampling_rule, baseRatePct: 25, maxRatePct: 80 },
  });
  assert.equal(a.content.baseRatePct, 25);
  assert.equal(a.contentHash, b.contentHash);
});

test("export bundles are signed, carry only what is live, and import as drafts that still need approval", async () => {
  const app = await boot();
  await goLive(
    app,
    "sampling_rule",
    "*",
    { ...STARTERS.sampling_rule, baseRatePct: 33 },
    QA,
    ADMIN,
  );
  const bundle = app.settings.exportBundle(ADMIN);
  assert.equal(bundle.items.length, 1);
  const other = await boot();
  const out = await other.settings.importBundle(QA, bundle);
  assert.equal(out.created.length, 1);
  assert.equal(
    other.settings.resolve("sampling_rule"),
    null,
    "imports never go live by themselves",
  );
  const v = other.settings.getVersion(out.created[0]);
  assert.equal(v.status, "draft");
  assert.equal(v.origin?.kind, "import");
  assert.equal(v.content.baseRatePct, 33);
  const tampered = JSON.parse(JSON.stringify(bundle));
  tampered.items[0].content.baseRatePct = 1;
  await rejects(() => other.settings.importBundle(QA, tampered), "INVALID", /signature/);
  const foreign = await (
    await import("../../src/backend/runtime/app")
  ).createApp({ secret: "a-different-secret-a-different-secret-12" } as never);
  await rejects(() => foreign.settings.importBundle(QA, bundle), "INVALID", /signature/);
  const again = await app.settings.importBundle(QA, bundle);
  assert.equal(again.skipped[0].why, "already in force");
});

test("comparing versions lists exactly what changed, keyed by id for lists", () => {
  const a = {
    options: [
      { key: "x", label: "One", n: 1 },
      { key: "y", label: "Two" },
    ],
    rate: 20,
  };
  const b = {
    options: [
      { key: "x", label: "One", n: 2 },
      { key: "z", label: "Three" },
    ],
    rate: 20,
  };
  const ch = diffContent(a, b);
  const by = Object.fromEntries(ch.map((c) => [c.path, c.type]));
  assert.deepEqual(by, {
    "options[x].n": "changed",
    "options[y]": "removed",
    "options[z]": "added",
  });
  assert.deepEqual(diffContent({ a: 1 }, { a: 1 }), []);
});

test("through the API: roles, concurrency token, check, submit, approve with a date, and plain errors", async () => {
  const app = await boot();
  const created = await bff(app, QA, "POST", "/settings", {
    kind: "evidence_checklist",
    name: "Quality checklist",
    scope: "*",
  });
  assert.equal(created.status, 201);
  const vid = created.body.versionId;
  const detail = await bff(app, QA, "GET", `/settings/versions/${encodeURIComponent(vid)}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.capabilities.canEdit, true);
  assert.equal(detail.body.capabilities.canApprove, false);
  const edit = await bff(app, QA, "POST", `/settings/versions/${encodeURIComponent(vid)}`, {
    rev: detail.body.rev,
    changeNote: "tuned",
  });
  assert.equal(edit.status, 200);
  const stale = await bff(app, QA, "POST", `/settings/versions/${encodeURIComponent(vid)}`, {
    rev: detail.body.rev,
    changeNote: "again",
  });
  assert.equal(stale.status, 409);
  const chk = await bff(app, QA, "POST", `/settings/versions/${encodeURIComponent(vid)}/check`);
  assert.equal(chk.body.validation.valid, true);
  assert.equal(
    (await bff(app, QA, "POST", `/settings/versions/${encodeURIComponent(vid)}/submit`, {})).status,
    200,
  );
  const self = await bff(
    app,
    QA,
    "POST",
    `/settings/versions/${encodeURIComponent(vid)}/approve`,
    {},
  );
  assert.equal(self.status, 403);
  const trainer = await bff(app, who("t1", "trainer"), "GET", "/settings/overview");
  assert.equal(trainer.body.canSeeAny, false);
  assert.equal(trainer.body.settings.length, 0);
  const ok = await bff(
    app,
    ADMIN,
    "POST",
    `/settings/versions/${encodeURIComponent(vid)}/approve`,
    { note: "looks right" },
  );
  assert.equal(ok.status, 200);
  assert.equal(ok.body.version.status, "active");
  const bad = await bff(app, QA, "POST", "/settings", { kind: "nope", name: "X" });
  assert.equal(bad.status, 422);
});
