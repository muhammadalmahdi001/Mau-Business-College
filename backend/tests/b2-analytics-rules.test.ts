import test from "node:test";
import assert from "node:assert/strict";
import { percentile, median, bradford, bradfordBand, pct } from "../src/lib/b2-stats-rules.js";
import { summariseDefinition, stageDwell, bottleneck } from "../src/lib/wf-analytics-rules.js";
import {
  funnel,
  offerStats,
  capacityLines,
  waiting,
  appealStats,
} from "../src/lib/adm-funnel-rules.js";
import {
  absencePatterns,
  clashes,
  hiringFunnel,
  contractHorizon,
  latenessByPerson,
} from "../src/lib/hr-analytics-rules.js";
import {
  expectedProgress,
  behindSchedule,
  coiCompliance,
  packReadRate,
  exceptionAgeing,
  rollUp,
} from "../src/lib/gov-analytics-rules.js";

const d = (s: string) => new Date(s + "T00:00:00Z");

test("percentile interpolates and handles empty input", () => {
  assert.equal(percentile([], 50), 0);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(percentile([10], 90), 10);
  assert.equal(percentile([0, 100], 90), 90);
  assert.equal(pct(1, 0), 0);
});

test("Bradford factor and bands", () => {
  assert.equal(bradford(3, 6), 54);
  assert.equal(bradfordBand(54), "watch");
  assert.equal(bradfordBand(125), "talk");
  assert.equal(bradfordBand(400), "warning");
  assert.equal(bradfordBand(10), "none");
});

test("workflow: cycle time, breach and bottleneck", () => {
  const now = d("2027-03-10");
  const rows = [
    {
      id: "a",
      definitionId: "x",
      status: "approved",
      startedAt: d("2027-03-01"),
      completedAt: d("2027-03-02"),
      dueAt: d("2027-03-05"),
      overdueAt: null,
      resubmitCount: 0,
      escalationLevel: 0,
    },
    {
      id: "b",
      definitionId: "x",
      status: "in_progress",
      startedAt: d("2027-03-01"),
      completedAt: null,
      dueAt: d("2027-03-04"),
      overdueAt: d("2027-03-05"),
      resubmitCount: 1,
      escalationLevel: 1,
    },
  ];
  const s = summariseDefinition("x", rows, now);
  assert.equal(s.total, 2);
  assert.equal(s.open, 1);
  assert.equal(s.medianHours, 24);
  assert.equal(s.breachedPct, 50);
  assert.equal(s.escalatedPct, 50);
  const acts = ["a", "b", "c"].flatMap((id, i) => [
    {
      instanceId: id,
      stageOrder: 1,
      action: "approved",
      actedAt: new Date(d("2027-03-01").getTime() + (i + 1) * 3_600_000),
    },
    {
      instanceId: id,
      stageOrder: 2,
      action: "approved",
      actedAt: new Date(d("2027-03-01").getTime() + (i + 1) * 3_600_000 + 10 * 3_600_000),
    },
  ]);
  const inst = ["a", "b", "c"].map((id) => ({ ...rows[0], id }));
  const dw = stageDwell(inst, acts);
  assert.equal(dw.length, 2);
  assert.equal(bottleneck(dw)?.stageOrder, 2);
  assert.equal(bottleneck(dw, 10), null);
});

test("admissions: funnel, offers, capacity bands, waiting, appeals", () => {
  const apps = [
    { id: "1", status: "SUBMITTED", programmeId: "p", createdAt: d("2027-01-01") },
    { id: "2", status: "ADMITTED", programmeId: "p", createdAt: d("2027-01-02") },
    { id: "3", status: "ADMITTED", programmeId: "p", createdAt: d("2027-01-03") },
  ];
  assert.equal(funnel(apps).find((f) => f.stage === "ADMITTED")?.count, 2);
  assert.equal(waiting(apps, d("2027-01-20"))[0].id, "1");
  const offers = [
    {
      applicationId: "2",
      status: "accepted",
      issuedAt: d("2027-02-01"),
      respondedAt: d("2027-02-03"),
      expiresAt: null,
      programmeId: "p",
      intakeKey: "2027-09",
    },
    {
      applicationId: "3",
      status: "declined",
      issuedAt: d("2027-02-01"),
      respondedAt: d("2027-02-05"),
      expiresAt: null,
      programmeId: "p",
      intakeKey: "2027-09",
    },
  ];
  const o = offerStats(offers);
  assert.equal(o.acceptancePct, 50);
  assert.equal(o.medianDaysToRespond, 3);
  const lines = capacityLines(
    [
      { programmeId: "p", intakeKey: "2027-09", capacity: 1 },
      { programmeId: "p", intakeKey: "2028-01", capacity: 10 },
    ],
    offers,
  );
  assert.equal(lines[0].band, "full");
  assert.equal(lines[1].band, "open");
  const a = appealStats([
    {
      status: "decided",
      decisionStatus: "upheld",
      createdAt: d("2027-03-01"),
      decidedAt: d("2027-03-11"),
    },
    { status: "open", decisionStatus: null, createdAt: d("2027-03-01"), decidedAt: null },
  ]);
  assert.equal(a.open, 1);
  assert.equal(a.upheldPct, 100);
  assert.equal(a.medianDaysToDecide, 10);
});

test("hr: absence watch, leave clashes, funnel, horizon, lateness", () => {
  const leave = [
    {
      userId: "u",
      leaveType: "sick",
      startDate: d("2027-03-01"),
      endDate: d("2027-03-02"),
      days: 2,
      status: "approved",
    },
    {
      userId: "u",
      leaveType: "sick",
      startDate: d("2027-03-10"),
      endDate: d("2027-03-10"),
      days: 1,
      status: "approved",
    },
    {
      userId: "u",
      leaveType: "sick",
      startDate: d("2027-03-20"),
      endDate: d("2027-03-20"),
      days: 1,
      status: "pending",
    },
  ];
  const ab = absencePatterns(leave, d("2027-01-01"), d("2027-06-01"));
  assert.equal(ab[0].spells, 2);
  assert.equal(ab[0].score, 12);
  const annual = [1, 2, 3].map((i) => ({
    userId: "v" + i,
    leaveType: "annual",
    startDate: d("2027-03-02"),
    endDate: d("2027-03-03"),
    days: 2,
    status: "approved",
  }));
  const cl = clashes(annual, () => "dept", d("2027-03-01"), d("2027-03-05"), 2);
  assert.deepEqual(
    cl.map((c) => c.day),
    ["2027-03-02", "2027-03-03"],
  );
  const cands = [
    { stage: "hired", vacancyId: "v", createdAt: d("2027-01-01"), updatedAt: d("2027-01-31") },
    { stage: "offer", vacancyId: "v", createdAt: d("2027-01-01"), updatedAt: d("2027-01-10") },
    { stage: "rejected", vacancyId: "v", createdAt: d("2027-01-01"), updatedAt: d("2027-01-10") },
  ];
  const f = hiringFunnel(cands);
  assert.equal(f.find((x) => x.stage === "offer")?.reached, 2);
  assert.equal(f.find((x) => x.stage === "hired")?.reached, 1);
  const h = contractHorizon(
    [
      { userId: "a", endDate: d("2027-03-20"), status: "active", contractType: "fixed_term" },
      { userId: "b", endDate: d("2027-01-01"), status: "active", contractType: "fixed_term" },
    ],
    d("2027-03-01"),
  );
  assert.equal(h.in30, 1);
  assert.equal(h.expired, 1);
  const att = Array.from({ length: 10 }, (_, i) => ({
    userId: "z",
    status: i < 4 ? "late" : "present",
    day: d("2027-03-01"),
  }));
  assert.equal(latenessByPerson(att)[0].latePct, 40);
});

test("governance: even-pace expectation, behind schedule, COI, read rate, exception ageing", () => {
  const o = {
    perspective: "academic",
    status: "on_track",
    progress: 10,
    startDate: d("2027-01-01"),
    targetDate: d("2027-01-11"),
  };
  assert.equal(expectedProgress(o, d("2027-01-06")), 50);
  assert.equal(behindSchedule(o, d("2027-01-06")), true);
  assert.equal(behindSchedule({ ...o, status: "achieved" }, d("2027-01-06")), false);
  assert.equal(rollUp([o], d("2027-01-06"))[0].behind, 1);
  const c = coiCompliance(
    ["a", "b"],
    [
      { userId: "a", scope: "annual", status: "cleared", declaredAt: d("2027-02-01") },
      { userId: "b", scope: "annual", status: "declared", declaredAt: d("2026-02-01") },
    ],
    2027,
  );
  assert.equal(c.declared, 1);
  assert.deepEqual(c.missing, ["b"]);
  assert.equal(c.awaitingReview, 1);
  assert.equal(
    packReadRate(
      ["a", "b"],
      [
        { userId: "a", action: "open" },
        { userId: "a", action: "download" },
      ],
    ).readPct,
    50,
  );
  const e = exceptionAgeing(
    [
      {
        status: "approved",
        riskLevel: "high",
        createdAt: d("2026-10-01"),
        expiresAt: d("2027-03-10"),
      },
    ],
    d("2027-03-01"),
  );
  assert.equal(e.live, 1);
  assert.equal(e.expiringIn14, 1);
  assert.equal(e.longRunning, 1);
  assert.equal(e.highRiskLive, 1);
});
