import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/access-scope-rules.ts";
const now = new Date("2026-10-27T10:00:00Z");
const g = (o: Partial<R.Grant>): R.Grant => ({
  id: "g",
  userId: "u1",
  scopeType: "cohort",
  scopeId: "2026-JAN",
  permission: "grade",
  status: "active",
  expiresAt: null,
  grantedById: "a",
  approvedById: null,
  lastReviewedAt: null,
  createdAt: now,
  ...o,
});

test("ACL005: a cohort grant covers an assessment reached for a student in that intake, not another intake", () => {
  const gs = [g({})];
  assert.equal(
    R.allows(gs, now, { type: "assessment", id: "a1", ancestry: { cohort: "2026-JAN" } }, "grade"),
    true,
  );
  assert.equal(
    R.allows(gs, now, { type: "assessment", id: "a1", ancestry: { cohort: "2026-MAY" } }, "grade"),
    false,
  );
  assert.equal(
    R.allows(gs, now, { type: "assessment", id: "a1", ancestry: { cohort: "2026-JAN" } }, "manage"),
    false,
  );
});
test("ACL006: unit grant limits unit access and parent programme grant covers its units", () => {
  const unit = [g({ scopeType: "unit", scopeId: "u1", permission: "manage" })];
  assert.equal(R.allows(unit, now, { type: "unit", id: "u1" }, "manage"), true);
  assert.equal(R.allows(unit, now, { type: "unit", id: "u2" }, "view"), false);
  const prog = [g({ scopeType: "programme", scopeId: "p1", permission: "manage" })];
  assert.equal(
    R.allows(prog, now, { type: "unit", id: "u9", ancestry: { programme: "p1" } }, "manage"),
    true,
  );
});
test("ACL007/ACL008: assessment and content grants gate by permission rank", () => {
  const a = [g({ scopeType: "assessment", scopeId: "as1", permission: "grade" })];
  assert.equal(R.allows(a, now, { type: "assessment", id: "as1" }, "grade"), true);
  assert.equal(R.allows(a, now, { type: "assessment", id: "as1" }, "manage"), false);
  assert.equal(R.allows(a, now, { type: "assessment", id: "as2" }, "grade"), false);
  const c = [g({ scopeType: "content", scopeId: "l1", permission: "view" })];
  assert.equal(R.allows(c, now, { type: "content", id: "l1" }, "view"), true);
  assert.equal(R.allows(c, now, { type: "content", id: "l1" }, "manage"), false);
});
test("ACL028: list filters and denial messages", () => {
  assert.deepEqual(
    R.scopeFilter([g({ scopeType: "programme", scopeId: "p1" })], now, "programme"),
    ["p1"],
  );
  assert.equal(R.scopeFilter([], now, "programme"), null);
  assert.match(R.denialMessage("content", "manage"), /change this lesson or content item/);
  assert.match(R.denialMessage("assessment", "grade"), /grade this assessment/);
});
