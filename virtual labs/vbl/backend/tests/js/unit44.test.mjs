import test from "node:test";
import assert from "node:assert/strict";
import * as h from "../../vbl/static/app/helpers44.js";
import * as i18n from "../../vbl/static/app/i18n.js";
import * as sc from "../../vbl/static/app/shortcuts.js";
import * as off from "../../vbl/static/app/offline.js";

test("org tree nests departments and positions, and survives loops and missing parents", () => {
  const r = h.buildOrg([
    {
      id: "d1",
      name: "Ops",
      positions: [
        { id: "p1", title: "Head" },
        { id: "p2", title: "Clerk", reports_to: "p1" },
        { id: "p3", title: "Loop", reports_to: "p3" },
      ],
    },
    { id: "d2", name: "Stores", parent_id: "d1", positions: [] },
    { id: "d3", name: "Orphan", parent_id: "nope", positions: [] },
  ]);
  assert.equal(r.length, 2);
  assert.deepEqual(h.countOrg(r), { departments: 3, positions: 3 });
});
test("profile diff lists only real changes", () => {
  assert.deepEqual(
    h
      .diffProfile('{"before":{"name":"A","x":"1"},"after":{"name":"B","x":"1"}}')
      .map((d) => d.field),
    ["name"],
  );
  assert.deepEqual(h.diffProfile("not json"), []);
});
test("ageing buckets", () => {
  const now = Date.now(),
    d = (n) => new Date(now - n * 864e5).toISOString();
  const a = h.ageBuckets(
    [{ submitted_at: d(0) }, { submitted_at: d(3) }, { submitted_at: d(9) }],
    now,
  );
  assert.deepEqual(
    a.bands.map((b) => b.count),
    [1, 1, 1],
  );
  assert.equal(a.oldestDays, 9);
});
test("column mapping guesses, quotes and required check", () => {
  assert.deepEqual(h.csvHeader('"Full Name",SKU,"A ""b"""'), ["Full Name", "SKU", 'A "b"']);
  const g = h.guessMapping(
    ["Full Name", "Item Code", "Unit Price"],
    ["name", "sku", "price_minor"],
  );
  assert.deepEqual(g, { name: "Full Name", sku: "Item Code", price_minor: "Unit Price" });
  assert.deepEqual(h.mappingBody({ name: "name", sku: "Item Code" }, ["name", "sku"]), {
    sku: "Item Code",
  });
  assert.deepEqual(h.missingRequired({ name: "" }, ["name"]), ["name"]);
});
test("scenario helpers", () => {
  assert.throws(() => h.definitionFromText("[1]"));
  assert.throws(() => h.definitionFromText("{"));
  assert.equal(h.nextSteps("draft")[0][0], "IN_REVIEW");
  assert.deepEqual(h.nextSteps("RETIRED"), []);
  assert.equal(h.isStopped({ cap_micro: 0 }), true);
  assert.equal(h.isStopped({ cap_micro: null }), false);
});
test("i18n falls back to English and fills placeholders", () => {
  i18n.setLang("sw", { remember: false });
  assert.equal(i18n.t("Dashboard"), "Dashibodi");
  assert.equal(i18n.t("No such text"), "No such text");
  assert.equal(i18n.t("{title} loaded", { title: "X" }), "X imepakiwa");
  i18n.setLang("en", { remember: false });
  assert.equal(i18n.t("Dashboard"), "Dashboard");
});
test("shortcuts never fire plain keys while typing", () => {
  assert.equal(sc.actionFor({ key: "?" }, { typing: true }), null);
  assert.equal(sc.actionFor({ key: "?" }), "help");
  assert.equal(sc.actionFor({ key: "Enter", ctrlKey: true }, { typing: true }), "submit");
  assert.equal(sc.actionFor({ key: "d" }, { pendingG: 1000, now: 1500 }), "go:d");
  assert.equal(sc.actionFor({ key: "d" }, { pendingG: 1000, now: 9000 }), null);
});
test("offline copies: bounded, no sign-in screens, read-only", () => {
  const m = new Map(),
    store = {
      getItem: (k) => m.get(k) ?? null,
      setItem: (k, v) => m.set(k, v),
      removeItem: (k) => m.delete(k),
    };
  assert.equal(off.remember(store, { hash: "#/login", title: "x", html: "<p>x</p>" }), false);
  for (let i = 0; i < 12; i++)
    off.remember(store, { hash: "#/p" + i, title: "t", html: "<p>x</p>" });
  assert.equal(off.list(store).length, off.MAX_SNAPSHOTS);
  assert.match(
    off.readOnly("<input name=a><button>Go</button>"),
    /<input disabled.*<button disabled/,
  );
  off.forget(store);
  assert.equal(off.recall(store, "#/p11"), null);
});

test("accounting error helpers: fields per kind, parse and balance correcting lines, round trip", () => {
  assert.equal(h.hasSingleEntry("OMISSION"), true);
  assert.equal(h.hasSingleEntry("TRANSPOSITION"), false);
  assert.equal(h.hasSingleEntry("toString"), false);
  assert.deepEqual(
    h.suggestFields("COMMISSION").map((f) => f.name),
    ["wrong_account", "right_account", "side"],
  );
  assert.deepEqual(h.suggestFields("CASTING"), []);
  const lines = h.parseCorrectionLines("5200, D, 1,500.00\n1000; credit; 1500", "KES");
  assert.deepEqual(lines, [
    { account: "5200", debit: 150000, credit: 0 },
    { account: "1000", debit: 0, credit: 150000 },
  ]);
  assert.equal(h.correctionLinesToText(lines, "KES"), "5200, D, 1,500.00\n1000, C, 1,500.00");
  assert.deepEqual(h.parseCorrectionLines(h.correctionLinesToText(lines, "KES"), "KES"), lines);
  assert.throws(() => h.parseCorrectionLines("5200, D, 100", "KES"), /at least two/);
  assert.throws(() => h.parseCorrectionLines("5200, D, 100\n1000, C, 90", "KES"), /must be equal/);
  assert.throws(() => h.parseCorrectionLines("5200, D, 1.005\n1000, C, 1.005", "KES"));
  assert.throws(() => h.parseCorrectionLines("5200 D 100\n1000, C, 100", "KES"), /Line 1/);
  assert.throws(() => h.parseCorrectionLines("5200, D, 0\n1000, C, 0", "KES"), /above zero/);
  assert.deepEqual(
    h.parseCorrectionLines("5200, D, 500\n1000, C, 500", "UGX").map((l) => l.debit + l.credit),
    [500, 500],
  );
});
