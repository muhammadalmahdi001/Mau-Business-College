import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  authorizeProblem, cohortId, liveClassOidcRedirectUris, liveClassSsoStartUrl, liveRole,
  parseAttendancePassback, parseGradePassback,
  pkceChallenge, redirectWith, signChange, verifyChangeSignature,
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
  assert.equal(liveRole("PRINCIPAL"), "auditor");
  assert.equal(liveRole("PROGRAMME_COORDINATOR"), "auditor");
  assert.equal(liveRole("FINANCE_OFFICER"), null);
});
test("Live Class SSO launches through its configured OIDC client flow", () => {
  assert.equal(
    liveClassSsoStartUrl("https://live.example/"),
    "https://live.example/api/v1/auth/oidc/start",
  );
  assert.deepEqual(liveClassOidcRedirectUris("https://live.example/"), [
    "https://live.example/api/v1/auth/oidc/callback",
    "https://live.example/api/v1/auth/sso/callback",
  ]);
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
test("grade passback validates its signed-result envelope and checksum", () => {
  const items = [{ externalId: "ST001", attendancePct: 80, quizPct: 75, counted: 2 }];
  const checksum = createHash("sha256").update(JSON.stringify(items)).digest("hex");
  const payload = {
    eventId: "grades_abc123",
    type: "grades",
    cohortId: "DICT-2026-S1",
    checksum,
    sourceChecksum: "a".repeat(64),
    items,
  };
  assert.equal(parseGradePassback(payload).ok, true);
  assert.deepEqual(parseGradePassback({ ...payload, items: [{ ...items[0], quizPct: 101 }] }), {
    ok: false,
    reason: "invalid_grade_item",
  });
  assert.deepEqual(parseGradePassback({ ...payload, checksum: "b".repeat(64) }), {
    ok: false,
    reason: "checksum_mismatch",
  });
});
test("attendance passback validates item count and checksum", () => {
  const items = [{
    attendanceId: "att-1",
    studentId: "ST001",
    classRef: "LCS-class-1",
    cohortId: "DICT-2026-S1",
    status: "present",
    attendedMin: 45,
  }];
  const checksum = createHash("sha256").update(JSON.stringify(items)).digest("hex");
  const payload = {
    eventId: "attendance_batch-1",
    type: "attendance",
    batchId: "batch-1",
    checksum,
    count: 1,
    items,
  };
  assert.equal(parseAttendancePassback(payload).ok, true);
  assert.deepEqual(parseAttendancePassback({ ...payload, count: 2 }), {
    ok: false,
    reason: "invalid_envelope",
  });
});
