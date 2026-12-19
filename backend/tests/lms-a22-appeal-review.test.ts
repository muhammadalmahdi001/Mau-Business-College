import test from "node:test";
import assert from "node:assert/strict";
import { appealReviewerConflict, assignmentAppealProblem } from "../src/lib/exam-rules.js";

test("APL001: marker cannot decide the appeal on their own marking", () => {
  assert.match(
    appealReviewerConflict({ deciderId: "u1", markerId: "u1", studentUserId: "s1" }) ?? "",
    /another reviewer/,
  );
  assert.equal(
    appealReviewerConflict({ deciderId: "u2", markerId: "u1", studentUserId: "s1" }),
    null,
  );
});
test("APL001: student cannot decide their own appeal", () => {
  assert.match(
    appealReviewerConflict({ deciderId: "s1", markerId: null, studentUserId: "s1" }) ?? "",
    /own appeal/,
  );
});
test("APL001: assignment review needs released graded hand-in", () => {
  const base = {
    ownsSubmission: true,
    isDraft: false,
    graded: true,
    gradesVisible: true,
    visibleSince: new Date(),
    now: new Date(),
    hasOpenAppeal: false,
  };
  assert.equal(assignmentAppealProblem(base), null);
  assert.ok(assignmentAppealProblem({ ...base, gradesVisible: false }));
  assert.ok(assignmentAppealProblem({ ...base, hasOpenAppeal: true }));
});
