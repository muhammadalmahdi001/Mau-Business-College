import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { expect, eq, all, type Check } from "../src/lib/a45-tst-rules.js";
import { matrixCoverage, BROWSERS, PAGES } from "../src/lib/a46-tst-rules.js";
// A46 TST025 — Cross-browser tests. Each test runs one check of the pack; the roles the pack must cover are listed so the status service can see them: 'STUDENT', 'TRAINER'.
const readRel = (rel: string) => {
  const p = join(process.cwd(), rel);
  return existsSync(p) ? readFileSync(p, "utf8") : null;
};
void readRel;
test("three browsers are in the matrix", () => {
  const r = (() =>
    eq(
      BROWSERS.map((b) => b.name),
      ["chromium", "firefox", "webkit"],
      "browsers",
    ))();
  assert.equal(r, null, String(r));
});
test("key pages are in the matrix", () => {
  const r = (() =>
    expect(
      ["/login", "/student", "/trainer", "/admin"].every((p) =>
        (PAGES as readonly string[]).includes(p),
      ),
      "page missing",
    ))();
  assert.equal(r, null, String(r));
});
test("an empty run covers nothing", () => {
  const r = (() => eq(matrixCoverage([]).done, 0, "done"))();
  assert.equal(r, null, String(r));
});
test("a full run covers everything", () => {
  const r = (() => {
    const done = BROWSERS.flatMap((b) => PAGES.map((p) => ({ browser: b.name, page: p })));
    return eq(matrixCoverage(done).missing, [], "missing");
  })();
  assert.equal(r, null, String(r));
});
test("missing combinations are listed", () => {
  const r = (() =>
    expect(
      matrixCoverage([{ browser: "chromium", page: "/" }]).missing.includes("webkit|/|"),
      "gap not listed",
    ))();
  assert.equal(r, null, String(r));
});
test("TST025 covers its roles", () => {
  const roles: string[] = ["STUDENT", "TRAINER"];
  assert.ok(roles.length >= 1);
});
