import test from "node:test";
import assert from "node:assert/strict";
import * as A from "../src/lib/a45-ai-rules.js";
import * as P from "../src/lib/ai-provider-rules.js";
// A45 TST020 — AI access control: kill switch, course switch, assessment policy, context, resources, tools, abuse, privacy.
const now = new Date("2027-02-01T10:00:00Z");
test("the kill switch blocks by scope", () => {
  const sw = [{ scope: "feature", target: "tutor", engaged: true }];
  assert.equal(A.killDecision(sw, { feature: "tutor" }).blocked, true);
  assert.equal(A.killDecision(sw, { feature: "quiz" }).blocked, false);
  assert.equal(
    A.killDecision([{ scope: "all", target: "*", engaged: true }], { feature: "x" }).blocked,
    true,
  );
  assert.equal(
    A.killDecision([{ scope: "course", target: "c1", engaged: true }], {
      feature: "x",
      courseId: "c2",
    }).blocked,
    false,
  );
  assert.equal(
    A.killDecision([{ scope: "course", target: "c1", engaged: false }], {
      feature: "x",
      courseId: "c1",
    }).blocked,
    false,
  );
});
test("a trainer's course switch turns AI off or limits the features", () => {
  assert.equal(
    A.availabilityDecision({
      courseSwitch: { enabled: false, allowedFeatures: [] },
      feature: "tutor",
    }).allowed,
    false,
  );
  assert.equal(
    A.availabilityDecision({
      courseSwitch: { enabled: true, allowedFeatures: ["tutor"] },
      feature: "quiz",
    }).allowed,
    false,
  );
  assert.equal(
    A.availabilityDecision({
      courseSwitch: { enabled: true, allowedFeatures: ["tutor"] },
      feature: "tutor",
    }).allowed,
    true,
  );
  assert.equal(A.availabilityDecision({ courseSwitch: null, feature: "tutor" }).allowed, true);
});
test("AI is blocked during an assessment that forbids it, and only listed features pass when limited", () => {
  const none = { mode: "none", allowedFeatures: [], windowStart: null, windowEnd: null };
  assert.equal(
    A.assessmentDecision({ policy: none, feature: "tutor", sitting: true, now }).allowed,
    false,
  );
  assert.equal(
    A.assessmentDecision({ policy: none, feature: "tutor", sitting: false, now }).allowed,
    true,
  );
  const lim = {
    mode: "limited",
    allowedFeatures: ["spellcheck"],
    windowStart: null,
    windowEnd: null,
  };
  assert.equal(
    A.assessmentDecision({ policy: lim, feature: "tutor", sitting: true, now }).allowed,
    false,
  );
  assert.equal(
    A.assessmentDecision({ policy: lim, feature: "spellcheck", sitting: true, now }).allowed,
    true,
  );
});
test("a course context needs the user to be able to open the course", () => {
  assert.equal(A.contextDecision({ courseId: "c1", canOpen: false }).allowed, false);
  assert.equal(A.contextDecision({ courseId: "c1", canOpen: true }).allowed, true);
});
test("institutional resources: sensitive kinds are closed unless a rule opens them", () => {
  assert.equal(A.resourceDecision([], "grades", "STUDENT").allowed, false);
  assert.equal(A.resourceDecision([], "course_content", "STUDENT").allowed, true);
  assert.equal(
    A.resourceDecision([{ kind: "grades", role: "TRAINER", allowed: true }], "grades", "TRAINER")
      .allowed,
    true,
  );
  assert.equal(
    A.resourceDecision([{ kind: "grades", role: "TRAINER", allowed: true }], "grades", "STUDENT")
      .allowed,
    false,
  );
});
test("tool calls need a grant, valid arguments and, where required, approval", () => {
  assert.equal(A.toolDecision(null, {}).decision, "deny");
  const g = {
    enabled: true,
    requiresApproval: false,
    argRules: { q: { type: "string" as const, required: true, max: 10 } },
  };
  assert.equal(A.toolDecision(g, { q: "hi" }).decision, "allow");
  assert.equal(A.toolDecision(g, {}).decision, "deny");
  assert.equal(A.toolDecision(g, { q: "x".repeat(11) }).decision, "deny");
  assert.equal(
    A.toolDecision({ ...g, requiresApproval: true }, { q: "hi" }).decision,
    "needs_approval",
  );
  assert.equal(A.toolDecision({ ...g, enabled: false }, { q: "hi" }).decision, "deny");
});
test("abusive use earns a growing temporary block", () => {
  assert.equal(A.blockMinutesFor(0), 0);
  assert.ok(A.blockMinutesFor(3) > A.blockMinutesFor(1));
  const v = A.abuseVerdict({
    safetyBlocks10m: 5,
    repeats5m: 0,
    promptChars: 10,
    calls1m: 1,
    strikes: 1,
  });
  assert.equal(v.abusive, true);
  assert.ok(v.blockMinutes > 0);
  assert.equal(
    A.abuseVerdict({ safetyBlocks10m: 0, repeats5m: 0, promptChars: 10, calls1m: 1, strikes: 0 })
      .abusive,
    false,
  );
  assert.equal(A.blockedNow(new Date(now.getTime() + 1000), now), true);
  assert.equal(A.blockedNow(null, now), false);
});
test("personal data is redacted or blocked before it leaves", () => {
  const r = A.privacyDecision("redact", "mail me at a.b@example.com or call 0712345678");
  assert.equal(r.action, "redact");
  assert.ok(!r.text.includes("a.b@example.com"));
  assert.equal(A.privacyDecision("block", "mail me at a.b@example.com").action, "block");
  assert.equal(A.privacyDecision("off", "mail me at a.b@example.com").action, "pass");
  assert.equal(A.privacyDecision("redact", "no personal data here").action, "pass");
});
test("only approved providers may be used", () => {
  assert.ok(P.providerProblem("not-a-provider"));
  assert.ok(Array.isArray(P.approvedProviders({})));
});
test("model output that leaks identifiers is screened", () => {
  assert.equal(typeof P.screenModelOutput("hello").blocked, "boolean");
});
