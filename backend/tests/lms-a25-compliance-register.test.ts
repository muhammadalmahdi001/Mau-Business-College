import test from "node:test";
import assert from "node:assert/strict";
import {
  changedFields,
  requirementProblem,
  statusCounts,
} from "../src/lib/compliance-register-rules.js";

test("REG001: create needs regulator and requirement; PATCH checks only what is sent", () => {
  assert.match(requirementProblem({}) ?? "", /regulator/);
  assert.match(requirementProblem({ regulator: "TVETA" }) ?? "", /requirement/);
  assert.equal(
    requirementProblem({
      regulator: "TVETA",
      requirement: "Valid trainer licences on file",
      category: "ict",
      status: "pending",
    }),
    null,
  );
  assert.equal(requirementProblem({ status: "met" }, true), null);
  assert.match(requirementProblem({ status: "done" }, true) ?? "", /Status/);
  assert.match(requirementProblem({ category: "x" }, true) ?? "", /Category/);
  assert.match(requirementProblem({ nextReviewDue: "soon" }, true) ?? "", /date/);
  assert.match(requirementProblem({ evidenceDocUrl: "javascript:alert(1)" }, true) ?? "", /http/);
});
test("REG001: audit keeps only real changes", () => {
  const d = changedFields(
    { status: "pending", nextReviewDue: new Date("2026-12-01T00:00:00Z"), category: "general" },
    { status: "met", nextReviewDue: new Date("2026-12-01T00:00:00Z"), category: undefined },
  );
  assert.deepEqual(d, { status: { from: "pending", to: "met" } });
});
test("REG025: counts by status, overdue/soon reviews, mandatory not met, missing evidence, per regulator", () => {
  const now = new Date("2026-10-24T00:00:00Z");
  const rows = [
    {
      regulator: "TVETA",
      status: "met",
      mandatory: true,
      nextReviewDue: new Date("2027-06-01"),
      evidenceDocUrl: "https://x/y",
    },
    {
      regulator: "TVETA",
      status: "pending",
      mandatory: true,
      nextReviewDue: new Date("2026-10-01"),
      evidenceDocUrl: null,
    },
    {
      regulator: "ODPC",
      status: "in_progress",
      mandatory: false,
      nextReviewDue: new Date("2026-11-10"),
      evidenceDocUrl: null,
    },
    {
      regulator: "ODPC",
      status: "expired",
      mandatory: true,
      nextReviewDue: new Date("2026-01-01"),
      evidenceDocUrl: "https://x/z",
    },
  ];
  const c = statusCounts(rows, now);
  assert.deepEqual(c.byStatus, { pending: 1, in_progress: 1, met: 1, expired: 1 });
  assert.equal(c.overdueReview, 1); // the expired one is not counted again
  assert.equal(c.reviewDueSoon, 1);
  assert.equal(c.mandatoryNotMet, 2);
  assert.equal(c.noEvidence, 2);
  assert.equal(c.percentMet, 25);
  assert.deepEqual(
    c.byRegulator.map((r) => [r.regulator, r.total, r.met]),
    [
      ["ODPC", 2, 0],
      ["TVETA", 2, 1],
    ],
  );
  assert.equal(statusCounts([], now).percentMet, 0);
});
