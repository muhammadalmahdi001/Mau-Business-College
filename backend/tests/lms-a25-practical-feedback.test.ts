import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { practicalFeedbackNotice } from "../src/lib/cba-rules.js";

test("SKL015: notice only when there is feedback and results are visible; never names an outcome", () => {
  assert.equal(practicalFeedbackNotice("Weld a joint", 1, false, true), null);
  assert.equal(practicalFeedbackNotice("Weld a joint", 1, true, false), null);
  const n = practicalFeedbackNotice("Weld a joint", 2, true, true)!;
  assert.match(n.title, /attempt 2/);
  assert.doesNotMatch(n.body, /competent|not yet|score|marks/i);
});
test("SKL015: the student's own practical view is filtered by the shared visibility rule (source check)", () => {
  const src = readFileSync(new URL("../src/lib/cba-service.ts", import.meta.url), "utf8");
  const mine = src.slice(
    src.indexOf("export async function myPracticalResults"),
    src.indexOf("async function portfolioFacts"),
  );
  assert.match(mine, /assessmentVisibleToStudent/);
  assert.match(mine, /shown\.map/);
});

import { buildPortfolio } from "../src/lib/cba-rules.js";
test("STU032: the competency passport lists APPROVED portfolio items only, and adds a competency that has no other evidence", () => {
  const base = {
    student: { fullName: "A", studentNumber: "1", programme: "P" },
    records: [],
    evidence: [],
    assessments: [],
  };
  const p = buildPortfolio({
    ...base,
    portfolioItems: [
      {
        competency: "Welding",
        title: "Joint log",
        reviewStatus: "approved",
        reviewedAt: new Date("2026-10-01"),
        files: 2,
        verifications: 1,
      },
      {
        competency: "Welding",
        title: "Draft idea",
        reviewStatus: "submitted",
        reviewedAt: null,
        files: 0,
        verifications: 0,
      },
      {
        competency: "Safety",
        title: "Changes asked",
        reviewStatus: "changes_requested",
        reviewedAt: null,
        files: 0,
        verifications: 0,
      },
    ],
  });
  assert.deepEqual(
    p.competencies.map((c) => c.name),
    ["Welding"],
  );
  assert.deepEqual(
    p.competencies[0].portfolioItems.map((i) => i.title),
    ["Joint log"],
  );
  assert.equal(p.summary.portfolioItemsApproved, 1);
  assert.equal(buildPortfolio(base).summary.portfolioItemsApproved, 0);
});
