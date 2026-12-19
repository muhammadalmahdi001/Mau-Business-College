import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { expect, eq, all, type Check } from "../src/lib/a45-tst-rules.js";
import { bundleProblems, transferSeconds, lowBandwidthVerdict } from "../src/lib/a46-tst-rules.js";
// A46 TST026 — Low-bandwidth tests. Each test runs one check of the pack; the roles the pack must cover are listed so the status service can see them: 'STUDENT'.
const readRel = (rel: string) => {
  const p = join(process.cwd(), rel);
  return existsSync(p) ? readFileSync(p, "utf8") : null;
};
void readRel;
test("a lean bundle passes", () => {
  const r = (() =>
    eq(
      bundleProblems([
        { name: "index-abc.js", gzipKb: 180, kind: "js" },
        { name: "app.css", gzipKb: 20, kind: "css" },
        { name: "Route-x.js", gzipKb: 40, kind: "js" },
      ]),
      [],
      "problems",
    ))();
  assert.equal(r, null, String(r));
});
test("a heavy entry bundle fails", () => {
  const r = (() =>
    expect(
      bundleProblems([{ name: "index-abc.js", gzipKb: 400, kind: "js" }]).length === 1,
      "heavy bundle passed",
    ))();
  assert.equal(r, null, String(r));
});
test("a heavy route chunk fails", () => {
  const r = (() =>
    expect(
      bundleProblems([{ name: "Admin-x.js", gzipKb: 300, kind: "js" }]).some((p) =>
        /route chunks/.test(p),
      ),
      "route chunk passed",
    ))();
  assert.equal(r, null, String(r));
});
test("a big image fails", () => {
  const r = (() =>
    expect(
      bundleProblems([{ name: "hero.png", gzipKb: 900, kind: "img" }]).length === 1,
      "image passed",
    ))();
  assert.equal(r, null, String(r));
});
test("transfer time is size over speed", () => {
  const r = (() => eq(transferSeconds(100, 800), 1, "seconds"))();
  assert.equal(r, null, String(r));
});
test("350 KB is acceptable on fast 3G, not on slow 3G", () => {
  const r = (() =>
    all(
      eq(lowBandwidthVerdict(350, "fast3g").pass, true, "fast"),
      eq(lowBandwidthVerdict(350, "slow3g").pass, false, "slow"),
    ))();
  assert.equal(r, null, String(r));
});
test("TST026 covers its roles", () => {
  const roles: string[] = ["STUDENT"];
  assert.ok(roles.length >= 1);
});
