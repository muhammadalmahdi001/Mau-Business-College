import test from "node:test";
import assert from "node:assert/strict";
import * as E from "../src/lib/enrolment-ops-rules.js";
import { enrollmentGrantsAccess } from "../src/lib/enrolment-rules.js";
// A45 TST008 — course enrolment: status moves, reasons, windows, holds and access.
test("legal status moves", () => {
  assert.equal(E.transitionProblem("in_progress", "completed"), null);
  assert.equal(E.transitionProblem("withdrawn", "in_progress"), null);
  assert.equal(E.transitionProblem("failed", "in_progress"), null);
});
test("illegal status moves are refused with a reason", () => {
  assert.match(E.transitionProblem("completed", "in_progress")!, /cannot move/);
  assert.match(E.transitionProblem("in_progress", "in_progress")!, /already/);
  assert.match(E.transitionProblem("in_progress", "banana")!, /not an enrolment status/);
});
test("withdrawing or failing needs a reason, completing does not", () => {
  assert.ok(E.requiresReason("withdrawn"));
  assert.ok(E.requiresReason("failed"));
  assert.ok(!E.requiresReason("completed"));
});
test("a withdrawn learner has no access; completed and failed learners keep read access", () => {
  assert.equal(enrollmentGrantsAccess("withdrawn"), false);
  assert.equal(enrollmentGrantsAccess("completed"), true);
  assert.equal(enrollmentGrantsAccess("failed"), true);
  assert.equal(enrollmentGrantsAccess(null), true);
});
const d = (s: string) => new Date(s);
test("enrolment window validation", () => {
  assert.match(E.windowProblem({ startsAt: null, endsAt: null })!, /start date/);
  assert.match(
    E.windowProblem({ startsAt: d("2027-02-01"), endsAt: d("2027-01-01") }, d("2026-12-01"))!,
    /after the start/,
  );
  assert.match(
    E.windowProblem({ startsAt: null, endsAt: d("2020-01-01") }, d("2026-12-01"))!,
    /past/,
  );
  assert.equal(
    E.windowProblem({ startsAt: d("2027-01-01"), endsAt: d("2027-06-01") }, d("2026-12-01")),
    null,
  );
  assert.match(
    E.windowProblem({ startsAt: d("2027-01-01"), endsAt: d("2031-01-01") }, d("2026-12-01"))!,
    /three years/,
  );
});
test("window state", () => {
  const w = { startsAt: d("2027-01-01"), endsAt: d("2027-06-01") };
  assert.equal(E.windowState(w, d("2026-12-01")), "not_started");
  assert.equal(E.windowState(w, d("2027-03-01")), "open");
  assert.equal(E.windowState(w, d("2027-07-01")), "ended");
  assert.equal(E.windowState(null, d("2027-07-01")), "open");
});
test("holds need a known reason and lifting needs a note", () => {
  assert.ok(E.isHoldReason(Object.keys(E.HOLD_REASONS)[0]));
  assert.ok(E.holdProblem({ reasonCode: "nonsense" }));
  assert.ok(E.liftProblem({ status: "active" }, ""));
  assert.ok(E.studentExplanation("nonsense").length > 5);
});
