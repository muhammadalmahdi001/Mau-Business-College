// A19 (ADM031) — access review rules. Pure; no database.
import test from "node:test";
import assert from "node:assert/strict";
import {
  daysInactive,
  flagsFor,
  decisionProblem,
  summarise,
  type ReviewUser,
} from "../src/lib/access-review-rules.js";

const now = new Date("2026-10-22T09:00:00Z");
const ago = (d: number) => new Date(now.getTime() - d * 86_400_000);
const u = (o: Partial<ReviewUser> = {}): ReviewUser => ({
  id: "u1",
  email: "a@x.org",
  role: "TRAINER",
  isActive: true,
  lastLoginAt: ago(5),
  createdAt: ago(400),
  mfaEnabled: true,
  ...o,
});

test("days inactive counts from last sign-in, or from creation if never", () => {
  assert.equal(daysInactive(u({ lastLoginAt: ago(10) }), now), 10);
  assert.equal(daysInactive(u({ lastLoginAt: null, createdAt: ago(20) }), now), 20);
});
test("a recently active, reviewed trainer has no flags", () =>
  assert.deepEqual(flagsFor(u(), now, ago(10)), []));
test("a trainer idle 100 days is stale; 60 days is not", () => {
  assert.ok(flagsFor(u({ lastLoginAt: ago(100) }), now, null).includes("stale"));
  assert.ok(!flagsFor(u({ lastLoginAt: ago(60) }), now, null).includes("stale"));
});
test("privileged accounts go stale sooner and need MFA", () => {
  const f = flagsFor(u({ role: "ICT_ADMIN", lastLoginAt: ago(50), mfaEnabled: false }), now, null);
  assert.ok(f.includes("privileged_stale") && f.includes("no_mfa"));
});
test("a review inside 180 days silences stale and review-due flags", () => {
  const f = flagsFor(u({ lastLoginAt: ago(120) }), now, ago(30));
  assert.deepEqual(f, []);
  assert.ok(flagsFor(u({ lastLoginAt: ago(120) }), now, ago(200)).includes("review_due"));
});
test("never signed in is flagged after two weeks; deactivated accounts are not flagged", () => {
  assert.ok(
    flagsFor(u({ lastLoginAt: null, createdAt: ago(30) }), now, null).includes("never_signed_in"),
  );
  assert.ok(
    !flagsFor(u({ lastLoginAt: null, createdAt: ago(3) }), now, null).includes("never_signed_in"),
  );
  assert.deepEqual(flagsFor(u({ isActive: false, lastLoginAt: ago(400) }), now, null), []);
});
const base = {
  reviewerId: "r",
  reviewerRole: "SUPER_ADMIN",
  subjectId: "s",
  subjectRole: "TRAINER",
  subjectActive: true,
  decision: "keep",
  note: "",
  lastActiveSuperAdmin: false,
};
test("decision rules", () => {
  assert.equal(decisionProblem(base), null);
  assert.match(decisionProblem({ ...base, reviewerRole: "TRAINER" })!, /Only a super/);
  assert.match(decisionProblem({ ...base, reviewerId: "s" })!, /own access/);
  assert.match(decisionProblem({ ...base, subjectRole: "STUDENT" })!, /staff accounts/);
  assert.match(
    decisionProblem({ ...base, reviewerRole: "ICT_ADMIN", subjectRole: "SUPER_ADMIN" })!,
    /Only a super administrator can review/,
  );
  assert.match(decisionProblem({ ...base, decision: "deactivate", note: "short" })!, /at least 10/);
  assert.match(
    decisionProblem({
      ...base,
      decision: "deactivate",
      note: "left the college in July",
      lastActiveSuperAdmin: true,
      subjectRole: "SUPER_ADMIN",
    })!,
    /only active super/,
  );
  assert.match(
    decisionProblem({
      ...base,
      decision: "deactivate",
      note: "left the college in July",
      subjectActive: false,
    })!,
    /already deactivated/,
  );
  assert.equal(
    decisionProblem({ ...base, decision: "deactivate", note: "left the college in July" }),
    null,
  );
  assert.match(decisionProblem({ ...base, decision: "delete" })!, /keep or deactivate/);
});
test("summary counts flags", () => {
  const rows = [
    {
      ...u(),
      daysInactive: 5,
      flags: ["review_due" as const],
      lastReviewAt: null,
      lastDecision: null,
    },
    {
      ...u({ id: "u2" }),
      daysInactive: 99,
      flags: ["stale" as const, "review_due" as const],
      lastReviewAt: null,
      lastDecision: null,
    },
  ];
  assert.deepEqual(summarise(rows), {
    accounts: 2,
    neverSignedIn: 0,
    stale: 1,
    noMfa: 0,
    reviewDue: 2,
  });
});
