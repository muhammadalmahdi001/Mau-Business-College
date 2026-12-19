import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanCriteria, criteriaProblem, studentRubricView } from "../src/lib/cba-rules";

test("criteria keep trimmed rubric wording and drop empty wording", () => {
  const c = cleanCriteria([
    { name: " Safe set-up ", mandatory: true, competentWhen: " Guards fitted ", notYetWhen: "  " },
  ]);
  assert.deepEqual(c, [{ name: "Safe set-up", mandatory: true, competentWhen: "Guards fitted" }]);
});
test("rubric wording over 500 characters is refused", () => {
  assert.match(
    criteriaProblem([{ name: "A", mandatory: true, competentWhen: "x".repeat(501) }])!,
    /500/,
  );
  assert.equal(
    criteriaProblem([{ name: "A", mandatory: true, competentWhen: "x".repeat(500) }]),
    null,
  );
});
test("student rubric view exposes the rubric only, with the mandatory rule", () => {
  const v = studentRubricView({
    assessmentId: "a1",
    title: "Weld a joint",
    courseTitle: "Welding 1",
    instructions: null,
    competency: "Arc welding",
    criteria: [
      { name: "Safety", mandatory: true, competentWhen: "PPE worn" },
      { name: "Finish", mandatory: false },
    ],
  });
  assert.equal(v.criteria[0].competentWhen, "PPE worn");
  assert.equal(v.criteria[1].notYetWhen, null);
  assert.match(v.rule, /mandatory/);
  assert.deepEqual(Object.keys(v).sort(), [
    "assessmentId",
    "competency",
    "course",
    "criteria",
    "instructions",
    "rule",
    "title",
  ]);
});
