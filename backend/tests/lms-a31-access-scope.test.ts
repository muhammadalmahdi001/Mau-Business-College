import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/access-scope-rules.ts";
const now = new Date("2026-10-26T10:00:00Z");
const day = (n: number) => new Date(now.getTime() + n * 86_400_000);
const g = (o: Partial<R.Grant>): R.Grant => ({
  id: "g",
  userId: "u1",
  scopeType: "programme",
  scopeId: "p1",
  permission: "view",
  status: "active",
  expiresAt: null,
  grantedById: "a",
  approvedById: null,
  lastReviewedAt: null,
  createdAt: day(-10),
  ...o,
});

test("ACL004-008: grant input checks", () => {
  const ok = { userId: "u", scopeType: "unit", scopeId: "x", permission: "grade" };
  assert.equal(R.checkGrant(ok, now), null);
  assert.match(R.checkGrant({ ...ok, scopeType: "building" }, now)!, /Scope/);
  assert.match(R.checkGrant({ ...ok, permission: "own" }, now)!, /Permission/);
  assert.match(R.checkGrant({ ...ok, expiresAt: day(-1) }, now)!, /future/);
  assert.match(R.checkGrant({ ...ok, expiresAt: day(400) }, now)!, /one year/);
});
test("ACL004-008/028: unrestricted by default, limited once grants exist, parents cover children", () => {
  assert.equal(R.allows([], now, { type: "programme", id: "p1" }, "manage"), true);
  const gs = [g({ scopeId: "p1", permission: "manage" })];
  assert.equal(R.allows(gs, now, { type: "programme", id: "p1" }, "manage"), true);
  assert.equal(R.allows(gs, now, { type: "programme", id: "p2" }, "view"), false);
  assert.equal(
    R.allows(gs, now, { type: "unit", id: "u9", ancestry: { programme: "p1" } }, "grade"),
    true,
  );
  assert.equal(
    R.allows(gs, now, { type: "unit", id: "u9", ancestry: { programme: "p2" } }, "view"),
    false,
  );
  assert.equal(
    R.allows([g({ permission: "view" })], now, { type: "programme", id: "p1" }, "manage"),
    false,
  );
  assert.equal(
    R.allows([g({ expiresAt: day(-1) })], now, { type: "programme", id: "p2" }, "view"),
    true,
  );
  assert.deepEqual(R.scopeFilter(gs, now, "programme"), ["p1"]);
  assert.equal(R.scopeFilter(gs, now, "unit"), null);
});
test("ACL011/012/020: privileged grants need a second approver and duties stay separate", () => {
  assert.equal(R.needsApproval("programme", "manage"), true);
  assert.equal(R.needsApproval("unit", "view"), false);
  assert.match(
    R.canApprove({ grantedById: "a", userId: "u", status: "pending_approval" }, "a")!,
    /requested/,
  );
  assert.match(
    R.canApprove({ grantedById: "a", userId: "u", status: "pending_approval" }, "u")!,
    /own/,
  );
  assert.match(
    R.canApprove({ grantedById: "a", userId: "u", status: "active" }, "b")!,
    /not waiting/,
  );
  assert.equal(
    R.canApprove({ grantedById: "a", userId: "u", status: "pending_approval" }, "b"),
    null,
  );
  const existing = [g({ scopeType: "assessment", scopeId: "x", permission: "grade" })];
  assert.match(
    R.dutyConflict(
      existing,
      { userId: "u1", scopeType: "assessment", scopeId: "x", permission: "moderate" },
      now,
    )!,
    /grade and moderate/,
  );
  assert.equal(
    R.dutyConflict(
      existing,
      { userId: "u2", scopeType: "assessment", scopeId: "x", permission: "moderate" },
      now,
    ),
    null,
  );
});
test("ACL022/023: review queue and effective summary", () => {
  const due = R.dueForReview(
    [
      g({ id: "old", createdAt: day(-300) }),
      g({ id: "fresh", createdAt: day(-5) }),
      g({ id: "reviewed", createdAt: day(-300), lastReviewedAt: day(-20) }),
    ],
    now,
  );
  assert.deepEqual(
    due.map((x) => x.id),
    ["old"],
  );
  assert.equal(due[0].daysSinceReview, 300);
  const s = R.effectiveSummary(
    "TRAINER",
    [
      g({ permission: "view" }),
      g({ permission: "grade" }),
      g({ status: "pending_approval", scopeId: "p2" }),
    ],
    now,
  );
  assert.deepEqual(s.restrictedTypes, ["programme"]);
  assert.equal(s.scopes[0].permissions.length, 2);
  assert.equal(s.pendingApproval, 1);
});
test("ACL024: bursts of denied access are detected", () => {
  const t = (m: number) => new Date(now.getTime() + m * 60_000);
  const d = [0, 1, 2, 3, 4]
    .map((m) => ({ userId: "bad", at: t(m) }))
    .concat([
      { userId: "ok", at: t(0) },
      { userId: "ok", at: t(60) },
    ]);
  const b = R.unauthorizedBursts(d);
  assert.equal(b.length, 1);
  assert.equal(b[0].userId, "bad");
  assert.equal(b[0].count, 5);
  assert.equal(
    R.unauthorizedBursts([0, 20, 40, 60, 80].map((m) => ({ userId: "slow", at: t(m) }))).length,
    0,
  );
});
