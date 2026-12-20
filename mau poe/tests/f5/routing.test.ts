import { test } from "node:test";
import assert from "node:assert/strict";
import "./css-stub";
import { fallbackFor, ownersOf, routesFor, PERSONAS } from "../../src/frontend/app/routing";
import { matchRoute } from "../../src/frontend/app/router";
import { navigationFor } from "../../src/backend/bff/personas";

test("every menu link of every role opens a screen of that role", () => {
  for (const p of PERSONAS)
    for (const n of navigationFor(p))
      assert.ok(matchRoute(routesFor(p), n.route), `${p}: ${n.route}`);
});
test("old and mistyped links go to the nearest real screen of the same role", () => {
  assert.equal(fallbackFor("learner", "/submit"), "/portfolio/submit");
  assert.equal(fallbackFor("trainer", "/learners/P1"), "/learners?open=P1");
  assert.equal(fallbackFor("verifier", "/dash/verifier/consistency"), "/dash/consistency");
  assert.equal(fallbackFor("verifier", "/dash/anything"), "/dash");
  assert.equal(fallbackFor("verifier", "/console/x"), "/tools/x");
});
test("a screen of another role is reported as that role’s, not as missing", () => {
  assert.deepEqual(ownersOf("/verify/P1"), ["verifier"]);
  assert.deepEqual(ownersOf("/dash/verifier"), ["verifier"]);
  assert.ok(!ownersOf("/users").includes("learner"));
  assert.deepEqual(ownersOf("/nothing/here"), []);
});
