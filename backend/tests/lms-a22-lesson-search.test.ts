import test from "node:test";
import assert from "node:assert/strict";
import { lessonSearchWhere } from "../src/lib/lesson-search-rules.js";

test("SRCH013: a student only matches published, approved lessons in units they are enrolled in", () => {
  const w = lessonSearchWhere("STUDENT", "u1") as any;
  assert.equal(w.isPublished, true);
  assert.equal(w.approvalStatus, "approved");
  const e = w.module.course.unit.enrollments.some;
  assert.deepEqual(e.status, { not: "withdrawn" });
  assert.equal(e.student.userId, "u1");
});
test("SRCH013: trainers are limited to their own courses; oversight sees all; others see none", () => {
  assert.equal((lessonSearchWhere("TRAINER", "t1") as any).module.course.trainer.userId, "t1");
  assert.deepEqual(lessonSearchWhere("QA_OFFICER", "q"), {});
  assert.equal(lessonSearchWhere("LIBRARIAN", "l"), null);
  assert.equal(lessonSearchWhere("EXTERNAL_EXAMINER", "x"), null);
});
