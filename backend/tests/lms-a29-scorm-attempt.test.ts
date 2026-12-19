import { test } from "node:test";
import assert from "node:assert/strict";
import { attemptAccessProblem, scoreProblem } from "../src/lib/scorm-attempt-rules";

test("score must sit inside the package's own min and max (default 0-100)", () => {
  assert.equal(scoreProblem({ scoreRaw: 80 }, null), null);
  assert.match(scoreProblem({ scoreRaw: 900 }, null)!, /above/);
  assert.match(scoreProblem({ scoreRaw: -1 }, null)!, /below/);
  assert.equal(scoreProblem({ scoreRaw: 45 }, { scoreMin: 0, scoreMax: 50 }), null);
  assert.match(scoreProblem({ scoreRaw: 60 }, { scoreMin: 0, scoreMax: 50 })!, /maximum 50/);
  assert.match(scoreProblem({ scoreMin: 10, scoreMax: 5 }, null)!, /minimum score above/);
  assert.match(scoreProblem({ scoreRaw: NaN }, null)!, /number/);
  assert.equal(scoreProblem({ lessonStatus: "completed" }, null), null);
});
test("attempt access: unknown package 404, not enrolled 403", () => {
  assert.equal(attemptAccessProblem({ packageExists: false, enrolled: false })!.status, 404);
  assert.equal(attemptAccessProblem({ packageExists: true, enrolled: false })!.status, 403);
  assert.equal(attemptAccessProblem({ packageExists: true, enrolled: true }), null);
});
