import test from "node:test";
import assert from "node:assert/strict";
import {
  normaliseGraceHours,
  isCredentialUsable,
  retirementTime,
  credentialState,
  DEFAULT_GRACE_HOURS,
} from "../src/integration/credential-rules.js";

const now = new Date("2026-10-23T12:00:00Z");
const h = (n: number) => new Date(now.getTime() + n * 3_600_000);

test("INTG050: grace hours default to 24 and must be a whole number from 1 to 168", () => {
  assert.equal(normaliseGraceHours(undefined), DEFAULT_GRACE_HOURS);
  assert.equal(normaliseGraceHours(""), 24);
  assert.equal(normaliseGraceHours(72), 72);
  assert.equal(normaliseGraceHours("12"), 12);
  for (const bad of [0, -1, 169, 1.5, "abc", NaN])
    assert.equal(normaliseGraceHours(bad), null, String(bad));
});
test("INTG050: a retiring credential works until its time, then stops; revoked never works", () => {
  assert.equal(isCredentialUsable({ status: "ACTIVE", expiresAt: null }, now), true);
  assert.equal(isCredentialUsable({ status: "ACTIVE", expiresAt: h(1) }, now), true);
  assert.equal(isCredentialUsable({ status: "ACTIVE", expiresAt: h(-1) }, now), false);
  assert.equal(isCredentialUsable({ status: "ACTIVE", expiresAt: now }, now), false);
  assert.equal(isCredentialUsable({ status: "REVOKED", expiresAt: null }, now), false);
});
test("INTG050: rotating again never extends an older credential's deadline", () => {
  assert.deepEqual(retirementTime(now, 24, null), h(24));
  assert.deepEqual(retirementTime(now, 24, h(6)), h(6));
  assert.deepEqual(retirementTime(now, 24, h(48)), h(24));
});
test("INTG050: states shown to the admin", () => {
  assert.equal(credentialState({ status: "ACTIVE" }, now), "active");
  assert.equal(credentialState({ status: "ACTIVE", expiresAt: h(5) }, now), "retiring");
  assert.equal(credentialState({ status: "ACTIVE", expiresAt: h(-5) }, now), "expired");
  assert.equal(credentialState({ status: "REVOKED", expiresAt: h(5) }, now), "revoked");
});
