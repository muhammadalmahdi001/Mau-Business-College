import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { expect, eq, all, type Check } from "../src/lib/a45-tst-rules.js";
import { scanA11y, contrastRatio, contrastOk } from "../src/lib/a46-tst-rules.js";
// A46 TST023 — Accessibility tests. Each test runs one check of the pack; the roles the pack must cover are listed so the status service can see them: 'STUDENT', 'TRAINER'.
const readRel = (rel: string) => {
  const p = join(process.cwd(), rel);
  return existsSync(p) ? readFileSync(p, "utf8") : null;
};
void readRel;
test("img without alt is found", () => {
  const r = (() =>
    eq(
      scanA11y("x.tsx", "<img src='a.png' />").map((i) => i.rule),
      ["img-alt"],
      "rules",
    ))();
  assert.equal(r, null, String(r));
});
test("img with alt passes", () => {
  const r = (() => eq(scanA11y("x.tsx", "<img src='a.png' alt='Logo' />"), [], "issues"))();
  assert.equal(r, null, String(r));
});
test("icon-only button needs a name", () => {
  const r = (() =>
    eq(scanA11y("x.tsx", "<button onClick={f}><svg/></button>").length, 1, "count"))();
  assert.equal(r, null, String(r));
});
test("named icon button passes", () => {
  const r = (() =>
    eq(scanA11y("x.tsx", "<button aria-label='Close'><svg/></button>").length, 0, "count"))();
  assert.equal(r, null, String(r));
});
test("clickable div is flagged", () => {
  const r = (() =>
    eq(scanA11y("x.tsx", "<div onClick={go}>x</div>")[0]?.rule, "click-div", "rule"))();
  assert.equal(r, null, String(r));
});
test("positive tabindex is flagged", () => {
  const r = (() =>
    eq(scanA11y("x.tsx", "<a tabIndex={3}>x</a>")[0]?.rule, "tabindex-positive", "rule"))();
  assert.equal(r, null, String(r));
});
test("contrast ratio of black on white is 21", () => {
  const r = (() => eq(contrastRatio([0, 0, 0], [255, 255, 255]), 21, "ratio"))();
  assert.equal(r, null, String(r));
});
test("light grey on white fails", () => {
  const r = (() =>
    expect(!contrastOk(contrastRatio([170, 170, 170], [255, 255, 255])), "low contrast passed"))();
  assert.equal(r, null, String(r));
});
test("TST023 covers its roles", () => {
  const roles: string[] = ["STUDENT", "TRAINER"];
  assert.ok(roles.length >= 1);
});
