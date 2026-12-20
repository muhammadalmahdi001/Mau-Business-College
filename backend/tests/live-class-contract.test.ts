import test from "node:test";
import assert from "node:assert/strict";
import {
  authorizeProblem, cohortId, liveRole, pkceChallenge, redirectWith, signChange, verifyChangeSignature,
} from "../src/lib/live-class-contract.js";

const client = { id: "c", redirectUris: ["https://live.example/cb"] };
const good = {
  response_type: "code", client_id: "c", redirect_uri: "https://live.example/cb", scope: "openid profile",
  state: "s", code_challenge: pkceChallenge("v".repeat(50)), code_challenge_method: "S256",
};
test("roles", () => {
  assert.equal(liveRole("STUDENT"), "student");
  assert.equal(liveRole("TRAINER"), "trainer");
  assert.equal(liveRole("ICT_ADMIN"), "admin");
  assert.equal(liveRole("FINANCE_OFFICER"), null);
});
test("cohort id is url-safe", () => assert.equal(cohortId("DICT 101/A", " 2026 S1 "), "DICT-101-A-2026-S1"));
test("signature accepts good, rejects tampered/stale", () => {
  const now = Date.now(), ts = String(now), body = '{"type":"cancelled"}';
  const sig = signChange("k".repeat(30), ts, body);
  assert.equal(verifyChangeSignature("k".repeat(30), ts, body, sig, now).ok, true);
  assert.equal(verifyChangeSignature("k".repeat(30), ts, body + " ", sig, now).ok, false);
  assert.equal(verifyChangeSignature("k".repeat(30), ts, body, sig, now + 10 * 60_000).ok, false);
  assert.equal(verifyChangeSignature("", ts, body, sig, now).ok, false);
});
test("authorize validation", () => {
  assert.equal(authorizeProblem(good, client), null);
  assert.equal(authorizeProblem({ ...good, redirect_uri: "https://evil/cb" }, client)?.fatal, true);
  assert.equal(authorizeProblem({ ...good, client_id: "x" }, client)?.fatal, true);
  assert.equal(authorizeProblem({ ...good, code_challenge_method: "plain" }, client)?.fatal, false);
  assert.ok(authorizeProblem({ ...good, scope: "profile" }, client));
  assert.ok(authorizeProblem({ ...good, state: undefined }, client));
});
test("redirectWith", () => assert.equal(redirectWith("https://a/b", { code: "1", x: undefined }), "https://a/b?code=1"));
