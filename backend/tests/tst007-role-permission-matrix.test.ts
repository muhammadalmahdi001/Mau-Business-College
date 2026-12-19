import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import * as T from "../src/lib/a45-tst-rules.js";
import * as D from "../src/lib/a44-dev-rules.js";
// A45 TST007 — role-permission matrix: read every route guard and check who can reach what.
const routes = path.resolve(import.meta.dirname, "../src/routes");
const files = fs
  .readdirSync(routes)
  .filter((f) => f.endsWith(".ts"))
  .map((f) => ({ file: f, text: fs.readFileSync(path.join(routes, f), "utf8") }));
const rows = T.roleMatrixFromSource(files);
test("the matrix reads a large number of guarded routes", () => {
  assert.ok(rows.length > 300, `only ${rows.length} guarded routes found`);
  assert.ok(T.roleCounts(rows).length > 10);
});
test("every role named in a guard is a known role", () => {
  assert.deepEqual(T.unknownRoles(rows), []);
});
test("learners never reach admin-only routes by name", () => {
  const f = T.matrixFindings(rows).filter((x) => x.rule === "learner-on-sensitive");
  assert.deepEqual(
    f.map((x) => `${x.method} ${x.path}`),
    [],
  );
});
test("no guard lists a role twice", () => {
  assert.deepEqual(
    T.matrixFindings(rows).filter((x) => x.rule === "duplicate-role"),
    [],
  );
});
test("STUDENT is not named on any A45 admin router", () => {
  for (const r of rows.filter(
    (x) =>
      /45\.ts$/.test(x.file) &&
      /(sso|kill|tool-grant|budget|settings|alert|sandbox|policy)/i.test(x.path),
  ))
    assert.ok(!r.roles.includes("STUDENT"), `${r.file} ${r.path}`);
});
test("the OpenAPI contract has guards on most operations", () => {
  const spec = JSON.parse(
    fs.readFileSync(path.resolve(import.meta.dirname, "../contracts/openapi.json"), "utf8"),
  );
  const c = T.guardCoverage(D.opsOf(spec));
  assert.ok(c.total > 1000);
  assert.ok(c.guarded / c.total > 0.8, `guarded share ${c.guarded}/${c.total}`);
});
test("matrix findings catch a learner on a sensitive route (rule check)", () => {
  const bad = T.matrixFindings([
    { file: "x.ts", method: "POST", path: "/api/admin/api-keys", roles: ["STUDENT"], via: "ep" },
  ]);
  assert.equal(bad[0].rule, "learner-on-sensitive");
  const wide = T.matrixFindings([
    { file: "x.ts", method: "GET", path: "/a", roles: [...T.ALL_ROLES].slice(0, 16), via: "ep" },
  ]);
  assert.ok(wide.some((x) => x.rule === "too-broad"));
});
