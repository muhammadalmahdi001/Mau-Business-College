import test from "node:test";
import assert from "node:assert/strict";
import {
  transitionProblem,
  assignProblem,
  decisionProblem,
  openProblem,
  similarityReviewProblem,
  similarityCaseDescription,
} from "../src/lib/integrity-case-rules.js";
test("INT013 transitions", () => {
  assert.equal(transitionProblem("under_review", "upheld"), null);
  assert.ok(transitionProblem("dismissed", "upheld"));
  assert.equal(transitionProblem("upheld", "appealed"), null);
  assert.ok(transitionProblem("under_review", "appealed"));
});
test("INT012 assignment", () => {
  assert.equal(assignProblem("REGISTRAR", "EXAMINATION_OFFICER", "under_review"), null);
  assert.ok(assignProblem("TRAINER", "REGISTRAR", "under_review"));
  assert.ok(assignProblem("REGISTRAR", "TRAINER", "under_review"));
  assert.ok(assignProblem("REGISTRAR", "REGISTRAR", "dismissed"));
});
test("decision rules", () => {
  const base = {
    role: "REGISTRAR",
    userId: "u1",
    assignedToId: "u1",
    from: "under_review",
    to: "upheld",
    sanction: "Written warning",
    note: "Verified passages",
  };
  assert.equal(decisionProblem(base), null);
  assert.ok(decisionProblem({ ...base, userId: "u2" }));
  assert.equal(decisionProblem({ ...base, userId: "u2", role: "SUPER_ADMIN" }), null);
  assert.ok(decisionProblem({ ...base, sanction: "" }));
  assert.ok(decisionProblem({ ...base, note: "ok" }));
  assert.ok(decisionProblem({ ...base, role: "QA_OFFICER" }));
});
test("open + similarity", () => {
  assert.ok(openProblem("STUDENT", "long enough text"));
  assert.ok(openProblem("TRAINER", "short"));
  assert.equal(openProblem("TRAINER", "Copied paragraph in Q3"), null);
  assert.ok(similarityReviewProblem("maybe", "note here"));
  assert.equal(similarityReviewProblem("concern", "overlap in Q2"), null);
  assert.match(similarityCaseDescription(81.4, "word_overlap", "Exam 1"), /81%/);
});
