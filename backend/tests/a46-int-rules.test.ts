import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/a46-int-rules.js";
// A46 INT rules: launch tokens, browser checks, proctoring policy, notice, consent, minimisation, alternatives.
test("launch tokens verify, expire and reject tampering", () => {
  const t = R.signLaunch("secret", R.launchClaims("j1", "a1", "u1", 1000));
  assert.ok(R.verifyLaunch("secret", t, 1001).ok);
  assert.ok(!R.verifyLaunch("secret", t, 1000 + R.LAUNCH_TTL_SEC + 1).ok);
  assert.ok(!R.verifyLaunch("other", t, 1001).ok);
  assert.ok(!R.verifyLaunch("secret", t.slice(0, -2) + "xx", 1001).ok);
});
test("browser check passes only with the approved browser and a matching hash", () => {
  const key = "abcdef0123456789",
    url = "https://lms.test/exam/1";
  assert.ok(
    R.checkBrowser({
      userAgent: "SEB/3.5",
      url,
      headerHash: R.sebHash(url, key),
      allowed: ["seb"],
      configKeys: [key],
    }).ok,
  );
  assert.ok(
    !R.checkBrowser({
      userAgent: "SEB/3.5",
      url,
      headerHash: "bad",
      allowed: ["seb"],
      configKeys: [key],
    }).ok,
  );
  assert.ok(!R.checkBrowser({ userAgent: "Chrome", url, allowed: ["seb"], configKeys: [key] }).ok);
});
test("policy problems: retention and viewer roles are validated", () => {
  assert.equal(R.policyProblem(R.defaultPolicy()), null);
  assert.ok(R.policyProblem({ ...R.defaultPolicy(), retentionDays: 0 }));
  assert.ok(R.policyProblem({ ...R.defaultPolicy(), viewerRoles: ["STUDENT"] }));
});
test("the notice lists exactly what is collected and no more", () => {
  const base = R.defaultPolicy();
  const n1 = R.noticeText(base, "Exam", 1);
  assert.ok(!/webcam/i.test(n1));
  const p = { ...base, captureVideo: true };
  assert.ok(R.collects(p).includes("webcam video"));
  assert.ok(/webcam/i.test(R.noticeText(p, "Exam", 1)));
});
test("consent states", () => {
  assert.equal(R.consentState(null, []), "none_required");
  assert.equal(R.consentState(2, []), "needed");
  assert.equal(R.consentState(2, [{ version: 2, withdrawnAt: null }]), "accepted");
  assert.equal(R.consentState(3, [{ version: 2, withdrawnAt: null }]), "stale");
  assert.equal(R.consentState(2, [{ version: 2, withdrawnAt: new Date() }]), "withdrawn");
  assert.ok(R.consentMessage("needed"));
});
test("results are minimised to what the policy allows and recordings are stripped for viewers", () => {
  const p = R.defaultPolicy();
  const out = R.minimiseResult(
    { jti: "j", status: "completed", videoRef: "v", audioRef: "a" } as never,
    p,
  ) as Record<string, unknown>;
  assert.equal(out.videoRef, undefined);
  assert.equal(out.audioRef, undefined);
  assert.equal(R.stripRecordings({ a: 1, recordingRef: "x" }).recordingRef, undefined);
  assert.ok(R.mayViewRecording("EXAMINATION_OFFICER", p));
  assert.ok(!R.mayViewRecording("STUDENT", p));
  assert.ok(R.retentionDue(new Date("2027-01-01"), p, new Date("2027-03-01")));
});
test("proctor sessions only move forward", () => {
  assert.equal(R.sessionTransition("issued", "launched"), null);
  assert.ok(R.sessionTransition("completed", "launched"));
  assert.ok(R.resultProblem(null));
});
test("alternatives to proctoring: request, decision and extra time rules", () => {
  assert.ok(R.altRequestProblem({ kind: "nonsense", reason: "disability" }));
  assert.ok(R.altDecisionProblem({ decision: "maybe" }));
  assert.ok(R.altDecisionProblem({ decision: "approved" }));
  assert.equal(R.altDecisionProblem({ decision: "approved", kind: "oral_viva" }), null);
  assert.equal(R.altExtraMinutes("invigilator_with_extra_time", 100), 25);
  assert.equal(R.altExtraMinutes("oral_viva", 100), 0);
  assert.ok(R.altNeedsRoom("adapted_room") && !R.altNeedsRoom("offline_paper"));
});
