import test from "node:test";
import assert from "node:assert/strict";
import {
  bridgeConfig,
  checkInbound,
  signBody,
  verifySignature,
} from "../src/lib/support-bridge-rules.ts";

const body = JSON.stringify({ externalRef: "EXT-1" });
test("SUP001: a correct signature verifies; tampering, staleness and missing headers fail", () => {
  const now = 1_000_000_000_000,
    ts = String(now);
  const sig = signBody("s3cret", ts, body);
  assert.equal(verifySignature("s3cret", ts, sig, body, now), null);
  assert.match(verifySignature("s3cret", ts, sig, body + " ", now)!, /match/);
  assert.match(verifySignature("other", ts, sig, body, now)!, /match/);
  assert.match(verifySignature("s3cret", ts, sig, body, now + 10 * 60 * 1000)!, /old/);
  assert.match(verifySignature("s3cret", undefined, sig, body, now)!, /Missing/);
  assert.match(verifySignature("s3cret", ts, "short", body, now)!, /match/);
});
test("SUP001: inbound payload validation", () => {
  const ok = {
    externalRef: "EXT-1",
    subject: "Lost login",
    body: "Cannot sign in",
    requesterEmail: "a@b.co",
  };
  assert.equal(checkInbound(ok), null);
  assert.match(checkInbound({ ...ok, externalRef: "x" })!, /externalRef/);
  assert.match(checkInbound({ ...ok, requesterEmail: "nope" })!, /requesterEmail/);
  assert.match(checkInbound({ ...ok, status: "weird" })!, /status/);
});
test("SUP001: config reports what is enabled without leaking credentials", () => {
  assert.deepEqual(bridgeConfig({}), {
    configured: false,
    inbound: false,
    outbound: false,
    url: null,
  });
  const c = bridgeConfig({
    SUPPORT_BRIDGE_SECRET: "x",
    SUPPORT_BRIDGE_URL: "https://user:pw@help.example/hook",
  });
  assert.equal(c.outbound, true);
  assert.doesNotMatch(String(c.url), /pw/);
});
