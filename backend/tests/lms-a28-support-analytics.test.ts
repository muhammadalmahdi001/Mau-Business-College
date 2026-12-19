import { test } from "node:test";
import assert from "node:assert/strict";
import {
  interventionRows,
  resourceEffectivenessRows,
  trainerSupportRows,
} from "../src/lib/support-analytics-rules";

test("resource signals", () => {
  const r = resourceEffectivenessRows([
    { course: "C", lesson: "A", views: 50, viewers: 20, completions: 2, enrolled: 30 },
    { course: "C", lesson: "B", views: 0, viewers: 0, completions: 0, enrolled: 30 },
    { course: "C", lesson: "D", views: 40, viewers: 25, completions: 24, enrolled: 30 },
  ]);
  assert.equal(
    r.find((x) => x.Lesson === "A")!.Signal,
    "Opened but rarely completed: review content",
  );
  assert.equal(r.find((x) => x.Lesson === "B")!.Signal, "Not opened by anyone");
  assert.equal(r[r.length - 1].Signal, "Healthy");
});
test("trainer support suggestions", () => {
  const now = new Date("2026-10-26T00:00:00Z");
  const old = { submittedAt: new Date("2026-10-01T00:00:00Z") };
  const r = trainerSupportRows(
    [
      {
        trainer: "T1",
        courses: 2,
        pendingMarking: Array(10).fill(old),
        gradedDays: [2, 4],
        openInterventions: 1,
        closedInterventions: 0,
      },
      {
        trainer: "T2",
        courses: 1,
        pendingMarking: [],
        gradedDays: [],
        openInterventions: 0,
        closedInterventions: 0,
      },
    ],
    now,
  );
  assert.equal(r[0]["Support suggestion"], "Offer marking support");
  assert.equal(r[1]["Avg days to mark"], "No marked work");
  assert.equal(r[1]["Support suggestion"], "No action");
});
test("intervention summary", () => {
  const d = (s: string) => new Date(s);
  const r = interventionRows(
    [
      {
        course: "C",
        status: "CLOSED",
        outcome: "Passed resit",
        createdAt: d("2026-10-01"),
        closedAt: d("2026-10-11"),
      },
      { course: "C", status: "OPEN", outcome: null, createdAt: d("2026-10-05"), closedAt: null },
    ],
    [{ status: "completed" }, { status: "no_show" }, { status: "no_show" }],
  );
  const v = (m: string) => r.find((x) => x.Measure === m)!.Value;
  assert.equal(v("Average days to close"), 10);
  assert.equal(v("Interventions open"), 1);
  assert.equal(v("Office-hour no-shows"), 2);
});
