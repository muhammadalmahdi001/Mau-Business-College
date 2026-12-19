import { test } from "node:test";
import assert from "node:assert/strict";
import { buildStudyPlan, renderStudyPlan, sessionsFor } from "../src/lib/study-plan-rules";

const now = new Date("2026-10-26T08:00:00Z");
const d = (n: number) => new Date(now.getTime() + n * 86_400_000);

test("sessions: assessments get 3, capped by days left", () => {
  assert.equal(sessionsFor({ unit: "U", title: "T", kind: "assessment", dueAt: d(5) }, now), 3);
  assert.equal(sessionsFor({ unit: "U", title: "T", kind: "assignment", dueAt: d(5) }, now), 2);
  assert.equal(sessionsFor({ unit: "U", title: "T", kind: "assessment", dueAt: d(1) }, now), 1);
});
test("plan never schedules after the due date or before today, max 2 per day", () => {
  const plan = buildStudyPlan(
    [
      { unit: "A", title: "Test", kind: "assessment", dueAt: d(3) },
      { unit: "B", title: "Essay", kind: "assignment", dueAt: d(3) },
    ],
    now,
  );
  for (const day of plan) {
    assert.ok(day.sessions.length <= 2);
    assert.ok(day.date >= "2026-10-26" && day.date <= "2026-10-29");
  }
  assert.equal(
    plan.reduce((n, x) => n + x.sessions.length, 0),
    5,
  );
});
test("past deadlines ignored; empty plan renders empty string", () => {
  assert.deepEqual(
    buildStudyPlan([{ unit: "A", title: "Old", kind: "assignment", dueAt: d(-1) }], now),
    [],
  );
  assert.equal(renderStudyPlan([]), "");
});
