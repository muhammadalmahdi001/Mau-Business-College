import test from "node:test";
import assert from "node:assert/strict";
import { reconcileUnit } from "../src/integration/reconcile-rules.js";

const now = new Date("2026-10-23T00:00:00Z");
const day = (n: number) => new Date(now.getTime() - n * 86_400_000);
const base = {
  unitId: "u",
  hasGradebookMapping: true,
  now,
  enrolments: [],
  sentEnrolmentIds: new Set<string>(),
  results: [],
  activityStudentIds: [],
};

test("a clean unit has no discrepancies", () => {
  const r = reconcileUnit({
    ...base,
    enrolments: [{ id: "e1", studentId: "s1" }],
    sentEnrolmentIds: new Set(["e1"]),
    results: [
      {
        id: "r1",
        studentId: "s1",
        status: "APPROVED",
        postedAt: day(1),
        decidedAt: day(2),
        submissionScore: 80,
      },
    ],
    activityStudentIds: ["s1"],
  });
  assert.equal(r.total, 0);
});
test("unsent enrolment, unposted approval, still-scored reversal, stale pending and orphan activity are all found", () => {
  const r = reconcileUnit({
    ...base,
    hasGradebookMapping: false,
    enrolments: [{ id: "e1", studentId: "s1" }],
    results: [
      {
        id: "r1",
        studentId: "s1",
        status: "APPROVED",
        postedAt: null,
        decidedAt: day(3),
        submissionScore: null,
      },
      {
        id: "r2",
        studentId: "s2",
        status: "REVERSED",
        postedAt: day(5),
        decidedAt: day(9),
        submissionScore: 70,
      },
      {
        id: "r3",
        studentId: "s3",
        status: "PENDING_APPROVAL",
        postedAt: null,
        decidedAt: day(20),
        submissionScore: null,
      },
      {
        id: "r4",
        studentId: "s4",
        status: "PENDING_APPROVAL",
        postedAt: null,
        decidedAt: day(2),
        submissionScore: null,
      },
    ],
    activityStudentIds: ["s9"],
  });
  assert.deepEqual(r.counts, {
    enrolment_not_sent: 1,
    approved_not_posted: 1,
    reversed_still_scored: 1,
    activity_without_enrolment: 1,
    stale_pending_approval: 1,
  });
  assert.equal(r.discrepancies[0].severity, "high");
  assert.match(
    r.discrepancies.find((d) => d.kind === "approved_not_posted")!.detail,
    /no gradebook mapping/,
  );
});
test("a reversed result already zeroed is fine, and finished students with results are not orphan activity", () => {
  const r = reconcileUnit({
    ...base,
    results: [
      {
        id: "r2",
        studentId: "s2",
        status: "REVERSED",
        postedAt: day(5),
        decidedAt: day(9),
        submissionScore: 0,
      },
    ],
    activityStudentIds: ["s2"],
  });
  assert.equal(r.total, 0);
});
