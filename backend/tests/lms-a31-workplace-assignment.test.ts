import test from "node:test";
import assert from "node:assert/strict";
import {
  canSubmit,
  checkAssignment,
  checkSignOff,
  checkSubmission,
  isLate,
  levelAfterSignOff,
  studentView,
} from "../src/lib/workplace-assignment-rules.ts";
test("CBA005: assignment needs title, a real brief and a competency", () => {
  const a = {
    title: "Fault finding",
    brief: "Diagnose the fault in the simulated workshop panel.",
    competencyId: "c1",
  };
  assert.equal(checkAssignment(a), null);
  assert.match(checkAssignment({ ...a, brief: "short" })!, /20/);
  assert.match(checkAssignment({ ...a, competencyId: "" })!, /competency/);
  assert.match(checkAssignment({ ...a, dueAt: new Date("2020-01-01") })!, /passed/);
});
test("CBA005: submission and resubmission limits", () => {
  assert.match(checkSubmission({ narrative: "too short" })!, /20/);
  assert.match(
    checkSubmission({ narrative: "I rewired the panel and tested it.", evidenceUrl: "http://x" })!,
    /https/,
  );
  assert.equal(canSubmit([]), null);
  assert.match(canSubmit([{ status: "submitted" }])!, /waiting/);
  assert.match(canSubmit([{ status: "competent" }])!, /already/);
  assert.equal(canSubmit([{ status: "not_yet_competent" }]), null);
  assert.match(
    canSubmit([
      { status: "not_yet_competent" },
      { status: "not_yet_competent" },
      { status: "not_yet_competent" },
    ])!,
    /attempts/,
  );
});
test("CBA005: sign-off needs a waiting submission, valid outcome and comment", () => {
  assert.match(checkSignOff("competent", "Good work", "competent")!, /waiting/);
  assert.match(checkSignOff("maybe", "Good work", "submitted")!, /Outcome/);
  assert.match(checkSignOff("competent", "ok", "submitted")!, /comment/);
  assert.equal(checkSignOff("not_yet_competent", "Redo step 3", "submitted"), null);
});
test("CBA005: lateness, level and student view", () => {
  assert.equal(isLate(new Date("2026-01-01"), new Date("2026-01-02")), true);
  assert.equal(isLate(null, new Date()), false);
  assert.equal(levelAfterSignOff(null), "competent");
  assert.equal(levelAfterSignOff("advanced"), "advanced");
  const a = { id: "a", title: "t", brief: "b", workplaceContext: null, dueAt: null };
  assert.equal(studentView(a, []).state, "to_do");
  const v = studentView(a, [
    { status: "not_yet_competent", submittedAt: new Date(), feedback: "Redo" },
  ]);
  assert.equal(v.attemptsLeft, 2);
  assert.equal(v.feedback, "Redo");
});
