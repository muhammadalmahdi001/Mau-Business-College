import test from "node:test";
import assert from "node:assert/strict";
import * as S from "../src/lib/access-scope-rules.ts";
import * as R from "../src/lib/access-ops-rules.ts";
const now = new Date("2026-10-27T10:00:00Z");
const day = (n: number) => new Date(now.getTime() + n * 86_400_000);
const hr = (n: number) => new Date(now.getTime() + n * 3_600_000);
const g = (o: Partial<S.Grant>): S.Grant => ({
  id: "g1",
  userId: "u1",
  scopeType: "programme",
  scopeId: "p1",
  permission: "manage",
  status: "active",
  expiresAt: null,
  grantedById: "a",
  approvedById: null,
  lastReviewedAt: null,
  createdAt: day(-5),
  ...o,
});
const unit = { type: "unit" as const, id: "un1", ancestry: { programme: "p1" } };

test("ACL013: parent grants cover children unless inheritance is off", () => {
  assert.equal(S.allows([g({})], now, unit, "manage"), true);
  assert.equal(S.allows([g({})], now, unit, "manage", { noInherit: new Set(["g1"]) }), false);
  const e = R.explainCoverage([g({})], now, unit, "manage");
  assert.deepEqual([e.allowed, e.via?.inherited, e.via?.scopeType], [true, true, "programme"]);
  const off = R.explainCoverage([g({})], now, unit, "manage", new Set(["g1"]));
  assert.equal(off.allowed, false);
  assert.match(off.reason, /inheritance is switched off/);
  assert.equal(
    R.explainCoverage([g({ scopeType: "unit", scopeId: "un1" })], now, unit, "view").via?.inherited,
    false,
  );
  assert.match(R.explainCoverage([], now, unit, "view").reason, /role's normal access/);
});
test("ACL014: a denial beats grants and honours scope, permission and expiry", () => {
  const rule = {
    userId: "u1",
    scopeType: "programme",
    scopeId: "p1",
    permission: "grade",
    expiresAt: null,
    revokedAt: null,
  };
  assert.ok(R.deniedBy([rule], unit, "grade", now));
  assert.equal(R.deniedBy([rule], unit, "manage", now), null);
  assert.ok(R.deniedBy([{ ...rule, permission: "view" }], unit, "manage", now));
  assert.ok(R.deniedBy([{ ...rule, permission: "*" }], unit, "view", now));
  assert.equal(R.deniedBy([{ ...rule, expiresAt: day(-1) }], unit, "grade", now), null);
  assert.equal(R.deniedBy([{ ...rule, revokedAt: now }], unit, "grade", now), null);
  assert.equal(R.deniedBy([{ ...rule, scopeId: "p2" }], unit, "grade", now), null);
  assert.match(
    R.denyRuleProblem({
      scopeType: "x",
      scopeId: "a",
      permission: "*",
      reason: "long enough reason",
    })!,
    /kind of thing/,
  );
  assert.match(
    R.denyRuleProblem({ scopeType: "unit", scopeId: "a", permission: "*", reason: "short" })!,
    /reason/,
  );
  assert.match(
    R.denyRuleProblem(
      {
        scopeType: "unit",
        scopeId: "a",
        permission: "*",
        reason: "long enough reason",
        expiresAt: day(400),
      },
      now,
    )!,
    /a year/,
  );
  assert.equal(
    R.denyRuleProblem(
      {
        scopeType: "unit",
        scopeId: "a",
        permission: "*",
        reason: "Under investigation",
        expiresAt: day(30),
      },
      now,
    ),
    null,
  );
});
test("ACL015: delegation limits and synthesized grants", () => {
  const src = g({
    scopeType: "assessment",
    scopeId: "as1",
    permission: "grade",
    expiresAt: day(20),
  });
  const ok = {
    fromUserId: "u1",
    toUserId: "u2",
    endsAt: day(10),
    reason: "On leave for two weeks",
  };
  assert.equal(R.delegationProblem(ok, src, now), null);
  assert.match(R.delegationProblem({ ...ok, fromUserId: "x" }, src, now)!, /hold yourself/);
  assert.match(R.delegationProblem({ ...ok, toUserId: "u1" }, src, now)!, /other than yourself/);
  assert.match(
    R.delegationProblem({ ...ok, endsAt: day(40) }, { ...src, expiresAt: null }, now)!,
    /at most 30 days/,
  );
  assert.match(R.delegationProblem({ ...ok, endsAt: day(25) }, src, now)!, /outlast/);
  assert.match(
    R.delegationProblem(ok, { ...src, scopeType: "programme", permission: "manage" }, now)!,
    /cannot be delegated/,
  );
  assert.match(R.delegationProblem(ok, { ...src, status: "revoked" }, now)!, /not active/);
  const d = {
    id: "d1",
    grantId: "g1",
    fromUserId: "u1",
    toUserId: "u2",
    startsAt: day(-1),
    endsAt: day(5),
    status: "active",
  };
  const dg = R.delegatedGrant(d, g({ permission: "manage" }));
  assert.deepEqual([dg.userId, dg.permission, dg.id], ["u2", "grade", "deleg:d1"]);
  assert.equal(R.delegationLive(d, true, now), true);
  assert.equal(R.delegationLive(d, false, now), false);
  assert.equal(R.delegationLive({ ...d, endsAt: day(-1) }, true, now), false);
});
test("ACL016: expiry list, renewal and reminders", () => {
  const list = R.expiringSoon(
    [
      g({ id: "a", expiresAt: day(3) }),
      g({ id: "b", expiresAt: day(30) }),
      g({ id: "c", expiresAt: null }),
    ],
    now,
    14,
  );
  assert.deepEqual(
    list.map((x) => [x.id, x.daysLeft]),
    [["a", 3]],
  );
  assert.match(
    R.renewalProblem({ status: "active", expiresAt: null }, day(30), "extend it", now)!,
    /nothing to renew/,
  );
  assert.match(
    R.renewalProblem({ status: "active", expiresAt: day(5) }, day(3), "extend it", now)!,
    /later than/,
  );
  assert.match(
    R.renewalProblem({ status: "active", expiresAt: day(5) }, day(400), "extend it", now)!,
    /a year/,
  );
  assert.match(R.renewalProblem({ status: "active", expiresAt: day(5) }, day(30), "", now)!, /why/);
  assert.equal(
    R.renewalProblem({ status: "active", expiresAt: day(5) }, day(60), "Contract extended", now),
    null,
  );
  assert.equal(R.reminderDue({ expiresAt: day(3) }, now), true);
  assert.equal(R.reminderDue({ expiresAt: day(10) }, now), false);
  assert.equal(R.reminderDue({ expiresAt: day(-1) }, now), false);
});
test("ACL021: change requests, decisions and patches", () => {
  const grant = { permission: "grade", expiresAt: day(10), status: "active" };
  assert.match(
    R.changeRequestProblem({ kind: "teleport", reason: "long enough reason" }, grant, now)!,
    /kind of change/,
  );
  assert.match(
    R.changeRequestProblem(
      { kind: "upgrade", newPermission: "view", reason: "long enough reason" },
      grant,
      now,
    )!,
    /more than/,
  );
  assert.match(
    R.changeRequestProblem(
      { kind: "downgrade", newPermission: "manage", reason: "long enough reason" },
      grant,
      now,
    )!,
    /less than/,
  );
  assert.match(
    R.changeRequestProblem({ kind: "extend", reason: "long enough reason" }, grant, now)!,
    /new end date/,
  );
  assert.equal(
    R.changeRequestProblem(
      { kind: "upgrade", newPermission: "manage", reason: "Taking over the unit" },
      grant,
      now,
    ),
    null,
  );
  assert.equal(
    R.changeRequestProblem({ kind: "revoke", reason: "Left the institution" }, grant, now),
    null,
  );
  const r = { status: "pending", requestedById: "a" };
  assert.match(R.changeDecisionProblem(r, "h", "a", true, null)!, /different person/);
  assert.match(R.changeDecisionProblem(r, "h", "h", true, null)!, /your own access/);
  assert.match(R.changeDecisionProblem(r, "h", "b", false, " ")!, /why/);
  assert.equal(R.changeDecisionProblem(r, "h", "b", true, null), null);
  assert.deepEqual(
    R.changePatch({ kind: "revoke", newPermission: null, newExpiresAt: null }, now),
    { status: "revoked", revokedAt: now },
  );
  assert.deepEqual(
    R.changePatch({ kind: "upgrade", newPermission: "manage", newExpiresAt: null }, now),
    { permission: "manage" },
  );
  assert.equal(R.upgradeNeedsFullApproval("programme", "manage"), true);
  assert.equal(R.upgradeNeedsFullApproval("unit", "manage"), false);
});
test("ACL030: emergency access limits, activity and review", () => {
  const ok = {
    userId: "u1",
    scopeType: "assessment",
    scopeId: "as1",
    permission: "grade",
    justification: "Marker unavailable and results due today",
    authorizedById: "boss",
    expiresAt: hr(2),
  };
  assert.equal(R.emergencyProblem(ok, now), null);
  assert.match(
    R.emergencyProblem({ ...ok, permission: "moderate" }, now)!,
    /view, grade or manage/,
  );
  assert.match(R.emergencyProblem({ ...ok, justification: "urgent" }, now)!, /justification/);
  assert.match(R.emergencyProblem({ ...ok, authorizedById: "u1" }, now)!, /Someone else/);
  assert.match(R.emergencyProblem({ ...ok, expiresAt: hr(6) }, now)!, /at most 4 hours/);
  assert.match(R.emergencyProblem({ ...ok, expiresAt: hr(-1) }, now)!, /future/);
  const e = {
    id: "e1",
    userId: "u1",
    scopeType: "assessment",
    scopeId: "as1",
    permission: "grade",
    status: "active",
    startsAt: hr(-1),
    expiresAt: hr(2),
    reviewedAt: null,
  };
  assert.equal(R.emergencyActive(e, now), true);
  assert.equal(R.emergencyActive({ ...e, expiresAt: hr(-0.5) }, now), false);
  assert.equal(
    S.allows([R.emergencyGrant(e)], now, { type: "assessment", id: "as1" }, "grade"),
    true,
  );
  assert.equal(R.emergencyNeedsReview({ ...e, status: "closed" }, now), true);
  assert.equal(R.emergencyNeedsReview(e, now), false);
  assert.match(
    R.emergencyReviewProblem(e, "r", "u1", "boss", "all good here, justified", now)!,
    /once the emergency access has ended/,
  );
  const done = { ...e, status: "closed" };
  assert.match(
    R.emergencyReviewProblem(done, "boss", "u1", "boss", "all good here, justified", now)!,
    /third person/,
  );
  assert.match(R.emergencyReviewProblem(done, "r", "u1", "boss", "ok", now)!, /Record what/);
  assert.equal(
    R.emergencyReviewProblem(done, "r", "u1", "boss", "Used to mark 12 scripts; justified", now),
    null,
  );
});
