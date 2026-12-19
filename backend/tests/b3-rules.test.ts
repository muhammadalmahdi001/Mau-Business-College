// B3 — pure-rule tests for the modules added in batch B3 (no database needed).
import test from "node:test";
import assert from "node:assert/strict";
import {
  score,
  ratingOf,
  mustEscalate,
  incidentRef,
  heatmap,
  reviewOverdue,
} from "../src/lib/exec-risk-rules.js";
import { bandFor as regBand, daysLeft, nextDueDate } from "../src/lib/gov-regulatory-rules.js";
import { bandFor as reviewBand, addMonths, daysUntil } from "../src/lib/gov-policy-review-rules.js";
import { flagFor, DEFAULTS, periodRange } from "../src/lib/exec-budget-rules.js";
import { guardCell, SMALL } from "../src/lib/exec-delivery-rules.js";
import { gradePoint, pointsToGrade } from "../src/lib/adm-eligibility-rules.js";
import { smsSegments, smsText, canRetry, unknownFields } from "../src/lib/adm-comms-rules.js";
import { cutoff, isDue, certificateNo } from "../src/lib/hr-retention-rules.js";
import {
  normEmail,
  normPhone,
  nameSimilarity,
  confidence,
} from "../src/lib/adm-duplicate-rules.js";

const now = new Date("2027-03-10T09:00:00Z");

test("risk scoring, rating bands and escalation", () => {
  assert.equal(score(4, 5), 20);
  assert.equal(ratingOf(20), "extreme");
  assert.equal(ratingOf(12), "high");
  assert.equal(ratingOf(6), "medium");
  assert.equal(ratingOf(5), "low");
  assert.equal(mustEscalate("critical"), true);
  assert.equal(mustEscalate("high"), true);
  assert.equal(mustEscalate("medium"), false);
  assert.equal(incidentRef(2027, 7), "INC-2027-0007");
  assert.equal(reviewOverdue(new Date("2027-01-01"), "active", now), true);
  assert.equal(reviewOverdue(new Date("2027-01-01"), "closed", now), false);
});

test("heat map counts every risk once", () => {
  const cells = heatmap([
    { likelihood: 5, impact: 5 },
    { likelihood: 5, impact: 5 },
    { likelihood: 1, impact: 1 },
  ]);
  assert.equal(cells.length, 25);
  assert.equal(
    cells.reduce((n, c) => n + c.count, 0),
    3,
  );
  assert.equal(cells.find((c) => c.likelihood === 5 && c.impact === 5)?.count, 2);
});

test("regulatory deadline bands and recurrence", () => {
  assert.equal(regBand("open", new Date("2027-03-01"), now), "overdue");
  assert.equal(regBand("open", new Date("2027-03-14"), now), "this_week");
  assert.equal(regBand("open", new Date("2027-04-01"), now), "this_month");
  assert.equal(regBand("open", new Date("2027-08-01"), now), "later");
  assert.equal(regBand("done", new Date("2027-03-01"), now), "closed");
  assert.equal(daysLeft(new Date("2027-03-20T09:00:00Z"), now), 10);
  assert.equal(nextDueDate(new Date("2027-03-31T00:00:00Z"), "none"), null);
  assert.ok(nextDueDate(new Date("2027-03-15T00:00:00Z"), "quarterly")! > new Date("2027-06-01"));
});

test("policy review bands and month arithmetic", () => {
  assert.equal(addMonths(new Date("2027-01-15T00:00:00Z"), 12).getUTCFullYear(), 2028);
  assert.equal(daysUntil(new Date("2027-03-15T09:00:00Z"), now), 5);
  assert.equal(reviewBand(new Date("2027-03-01"), now), "overdue");
});

test("budget flags and period parsing", () => {
  assert.equal(flagFor(100, 100, DEFAULTS, 0.5), "critical");
  assert.equal(flagFor(100, 85, DEFAULTS, 0.5), "warn");
  assert.equal(flagFor(100, 10, DEFAULTS, 0.9), "under");
  assert.equal(flagFor(100, 10, DEFAULTS, 0.2), "ok");
  assert.equal(flagFor(0, 5, DEFAULTS, 0.5), "no_budget");
  assert.equal(flagFor(0, 0, DEFAULTS, 0.5), "ok");
  assert.equal(periodRange("2026-S3"), null);
  const r = periodRange("2026-S2")!;
  assert.equal(r.from.getUTCMonth(), 6);
});

test("small cells are hidden", () => {
  assert.equal(guardCell(0), 0);
  assert.equal(guardCell(SMALL - 1), `fewer than ${SMALL}`);
  assert.equal(guardCell(SMALL), SMALL);
});

test("KCSE grade points round-trip", () => {
  assert.equal(gradePoint("A"), 12);
  assert.equal(gradePoint(" a- "), 11);
  assert.equal(gradePoint("Z"), null);
  assert.equal(pointsToGrade(12), "A");
});

test("SMS segments, retry limit and unknown merge fields", () => {
  assert.equal(smsSegments("x"), 1);
  assert.ok(smsSegments("x".repeat(400)) >= 3);
  assert.ok(smsText("S", "b".repeat(500)).length <= 320);
  assert.equal(canRetry({ status: "failed", attempts: 0 }), true);
  assert.equal(canRetry({ status: "sent", attempts: 0 }), false);
  assert.deepEqual(unknownFields("Dear {{name}} {{nonsense}}"), ["nonsense"]);
});

test("retention cut-off and certificate numbers", () => {
  assert.equal(cutoff(now, 12).getUTCFullYear(), 2026);
  assert.equal(isDue(new Date("2025-01-01"), 12, now), true);
  assert.equal(isDue(new Date("2027-01-01"), 12, now), false);
  assert.equal(certificateNo(now, 3), "HRD-2027-0003");
});

test("duplicate applicant matching", () => {
  assert.equal(normPhone("+254 712 345 678"), "712345678");
  assert.equal(normEmail("A.B+x@Gmail.com"), normEmail("ab@gmail.com"));
  assert.ok(nameSimilarity("Jane Wanjiru Kamau", "Kamau Jane Wanjiru") >= 0.9);
  assert.ok(nameSimilarity("Jane Kamau", "Peter Otieno") < 0.5);
  assert.equal(confidence(90), "very_likely");
  assert.equal(confidence(70), "likely");
  assert.equal(confidence(40), "possible");
});
