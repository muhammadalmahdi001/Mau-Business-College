import { test } from "node:test";
import assert from "node:assert/strict";
import { weightedCourseGrade } from "../src/lib/gradebook-engine";

test("practice quizzes do not move an unweighted course grade", () => {
  const r = weightedCourseGrade(
    [
      { category: "FORMATIVE_QUIZ", percent: 100 },
      { category: "CAT", percent: 50 },
    ],
    {},
  );
  assert.equal(r.percent, 50);
});
test("practice-only work gives no course grade", () => {
  assert.equal(
    weightedCourseGrade([{ category: "FORMATIVE_QUIZ", percent: 90 }], {}).percent,
    null,
  );
});
test("a trainer weight on practice quizzes is respected", () => {
  const r = weightedCourseGrade(
    [
      { category: "FORMATIVE_QUIZ", percent: 100 },
      { category: "CAT", percent: 50 },
    ],
    { FORMATIVE_QUIZ: 20, CAT: 80 },
  );
  assert.equal(r.percent, 60);
});
