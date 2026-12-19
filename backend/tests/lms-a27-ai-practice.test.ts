import test from "node:test";
import assert from "node:assert/strict";
import {
  practiceCount,
  practiceUnitProblem,
  practicePrompt,
  buildFallbackPractice,
} from "../src/lib/ai-practice-rules.js";
import { applyFeedbackProblem } from "../src/lib/ai-review-rules.js";
const T = [
  { title: "Double entry", summary: "Every debit has a credit.", sourceRef: "kb:1" },
  { title: "Trial balance", summary: "Lists balances.", sourceRef: "kb:2" },
];
test("practice rules", () => {
  assert.equal(practiceCount("revision-quiz"), 5);
  assert.equal(practiceCount("scenario", 99), 10);
  assert.ok(practiceUnitProblem("STUDENT", ["Bookkeeping"], "Accounting"));
  assert.equal(practiceUnitProblem("STUDENT", ["Bookkeeping"], "bookkeeping"), null);
  assert.equal(practiceUnitProblem("TRAINER", [], "x"), null);
  assert.match(practicePrompt("practice-questions", T, 3, ["Quiz 1"]), /Quiz 1/);
  assert.match(buildFallbackPractice("practice-questions", T, 2), /Q2\./);
  assert.match(buildFallbackPractice("case-study", T, 3), /Double entry/);
  assert.equal(buildFallbackPractice("scenario", [], 3), "");
});
test("AI079 only reviewing trainer decides once", () => {
  assert.equal(
    applyFeedbackProblem({
      role: "TRAINER",
      userId: "u1",
      sessionTrainerId: "u1",
      alreadyDecided: false,
    }),
    null,
  );
  assert.ok(
    applyFeedbackProblem({
      role: "TRAINER",
      userId: "u2",
      sessionTrainerId: "u1",
      alreadyDecided: false,
    }),
  );
  assert.ok(
    applyFeedbackProblem({
      role: "SUPER_ADMIN",
      userId: "a",
      sessionTrainerId: "u1",
      alreadyDecided: true,
    }),
  );
});
