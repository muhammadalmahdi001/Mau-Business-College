import test from "node:test";
import assert from "node:assert/strict";
import * as p from "../src/lib/a42-path-rules.ts";

const now = new Date("2026-11-08T00:00:00Z");
const steps: p.StepFact[] = [
  { id: "s1", unitId: "u1", order: 1, isOptional: false },
  { id: "s2", unitId: "u2", order: 2, isOptional: false, rule: { mode: "sequential" } },
  { id: "s3", unitId: "u3", order: 3, isOptional: true },
];
const facts = (o: Partial<p.LearnerFacts> = {}): p.LearnerFacts => ({
  now,
  completedUnitIds: [],
  bestScoreByUnit: {},
  ...o,
});

test("PATH002/003/007 prerequisite, sequential and completion unlocking", () => {
  const a = p.unlockState(
    { id: "x", unitId: "u9", order: 4, isOptional: false, rule: { prerequisiteUnitIds: ["u1"] } },
    steps,
    facts(),
  );
  assert.equal(a.status, "locked");
  assert.equal(a.blockedBy[0].code, "prerequisite");
  assert.equal(p.unlockState(steps[1], steps, facts()).status, "locked");
  assert.equal(
    p.unlockState(steps[1], steps, facts({ completedUnitIds: ["u1"] })).status,
    "available",
  );
  const c = p.unlockState(
    { id: "y", unitId: "u8", order: 5, isOptional: false, rule: { requirePreviousComplete: true } },
    [...steps, { id: "y", unitId: "u8", order: 5, isOptional: false }],
    facts({ completedUnitIds: ["u1", "u2"] }),
  );
  assert.equal(c.blockedBy.length, 0);
});
test("PATH004/005 optional steps do not count toward completion", () => {
  const s = p.pathState(steps, facts({ completedUnitIds: ["u1", "u2"] }));
  assert.equal(s.complete, true);
  assert.equal(s.mandatoryTotal, 2);
  assert.equal(s.optionalTotal, 1);
  assert.equal(s.progressPct, 100);
  assert.equal(s.nextStepId, "s3");
  assert.equal(p.pathState(steps, facts({ completedUnitIds: ["u1"] })).progressPct, 50);
});
test("PATH006 release dates and delays", () => {
  const dated: p.StepFact = {
    id: "d",
    unitId: "u5",
    order: 4,
    isOptional: false,
    rule: { releaseAt: new Date("2026-12-01T00:00:00Z") },
  };
  const u = p.unlockState(dated, steps, facts());
  assert.equal(u.status, "locked");
  assert.equal(u.releasesAt?.toISOString().slice(0, 10), "2026-12-01");
  assert.equal(
    p.unlockState(dated, steps, facts({ now: new Date("2026-12-02T00:00:00Z") })).status,
    "available",
  );
  const delayed: p.StepFact = {
    id: "e",
    unitId: "u6",
    order: 5,
    isOptional: false,
    rule: { releaseAfterStepId: "s1", releaseAfterDays: 7 },
  };
  assert.equal(p.unlockState(delayed, steps, facts()).releasesAt, null);
  const f = facts({ stepCompletedAt: { s1: new Date("2026-11-05T00:00:00Z") } });
  assert.equal(
    p.unlockState(delayed, steps, f).releasesAt?.toISOString().slice(0, 10),
    "2026-11-12",
  );
});
test("PATH008 score gate and PATH009 competency gate", () => {
  const g: p.StepFact = {
    id: "g",
    unitId: "u7",
    order: 3,
    isOptional: false,
    rule: { minScore: 60, scoreUnitId: "u2" },
  };
  assert.equal(p.unlockState(g, steps, facts({ bestScoreByUnit: { u2: 55 } })).status, "locked");
  assert.match(
    p.unlockState(g, steps, facts({ bestScoreByUnit: { u2: 55 } })).blockedBy[0].detail,
    /you have 55%/,
  );
  assert.equal(p.unlockState(g, steps, facts({ bestScoreByUnit: { u2: 60 } })).status, "available");
  const c: p.StepFact = {
    id: "c",
    unitId: "u8",
    order: 4,
    isOptional: false,
    rule: { competencyIds: ["k1"], minCompetencyLevel: "competent" },
  };
  assert.equal(
    p.unlockState(c, steps, facts({ competencyLevels: { k1: "developing" } })).status,
    "locked",
  );
  assert.equal(
    p.unlockState(c, steps, facts({ competencyLevels: { k1: "proficient" } })).status,
    "available",
  );
});
test("PATH022 RPL credit completes a step and is flagged", () => {
  const u = p.unlockState(steps[0], steps, facts({ creditedUnitIds: ["u1"] }));
  assert.equal(u.completed, true);
  assert.equal(u.credited, true);
  const r = p.applyRpl(steps, ["u1", "zzz"]);
  assert.equal(r.remainingMandatory, 1);
  assert.deepEqual(r.notOnPath, ["zzz"]);
});
test("rule validation and prerequisite cycles", () => {
  assert.equal(p.ruleProblem({ minScore: 150 }), "Minimum score is 1 to 100.");
  assert.equal(p.ruleProblem({ releaseAfterDays: 3 }), "Choose the step the delay counts from.");
  assert.equal(
    p.ruleProblem({ prerequisiteUnitIds: ["a"] }, ["b"]),
    "Prerequisites must be units on this path.",
  );
  assert.equal(
    p.ruleProblem({ prerequisiteUnitIds: ["a"] }, [], "a"),
    "A step cannot require its own unit.",
  );
  assert.deepEqual(
    p.prerequisiteCycle([
      { unitId: "a", prerequisiteUnitIds: ["b"] },
      { unitId: "b", prerequisiteUnitIds: ["a"] },
    ]),
    ["a", "b", "a"],
  );
  assert.equal(
    p.prerequisiteCycle([
      { unitId: "a", prerequisiteUnitIds: [] },
      { unitId: "b", prerequisiteUnitIds: ["a"] },
    ]),
    null,
  );
});
test("PATH010/011/023 remedial, enrichment and referral triggers", () => {
  assert.equal(
    p.metaProblem({ kind: "remedial", triggerUnitId: "u1" })?.startsWith("A remedial"),
    true,
  );
  assert.equal(p.metaProblem({ kind: "enrichment", triggerUnitId: "u1", atOrAbovePct: 85 }), null);
  const metas = [
    { pathId: "r", kind: "remedial", triggerUnitId: "u1", belowPct: 50, atOrAbovePct: null },
    { pathId: "e", kind: "enrichment", triggerUnitId: "u1", belowPct: null, atOrAbovePct: 85 },
  ];
  assert.deepEqual(
    p.triggeredPaths(metas, { u1: 40 }).map((x) => x.pathId),
    ["r"],
  );
  assert.deepEqual(
    p.triggeredPaths(metas, { u1: 90 }).map((x) => x.pathId),
    ["e"],
  );
  assert.deepEqual(p.triggeredPaths(metas, { u1: 70 }), []);
  assert.deepEqual(p.triggeredPaths(metas, {}), []);
  const t = p
    .referralTriggers({
      studentId: "s",
      lowScoreStreak: 2,
      daysSinceActivity: 20,
      failedPrereqAttempts: 0,
      attendancePct: 50,
      lockedMandatory: 1,
    })
    .map((x) => x.trigger);
  assert.deepEqual(t, ["low_scores", "stalled", "attendance"]);
});
test("PATH021 diagnostic placement", () => {
  const qs: p.DiagQuestion[] = [
    { id: "a", unitId: "u1", prompt: "?", options: ["x", "y"], answer: 0 },
    { id: "b", unitId: "u1", prompt: "?", options: ["x", "y"], answer: 1 },
    { id: "c", unitId: "u2", prompt: "?", options: ["x", "y"], answer: 0 },
    { id: "d", unitId: "u2", prompt: "?", options: ["x", "y"], answer: 0 },
  ];
  const r = p.placement(qs, { a: 0, b: 1, c: 1, d: 1 });
  assert.deepEqual(r.skippedUnitIds, ["u1"]);
  assert.equal(r.scorePct, 50);
  assert.equal(r.placement, "intermediate");
  assert.equal(p.diagnosticProblem([{ ...qs[0], answer: 5 }])?.includes("no valid correct"), true);
});
test("PATH012-014 revision plan, adaptive difficulty, alternative formats", () => {
  const plan = p.revisionPlan([
    {
      unitId: "u1",
      title: "Accounting",
      avgPct: 40,
      results: 3,
      outcomes: [{ outcome: "Trial balance", pct: 30 }],
    },
    {
      unitId: "u2",
      title: "Law",
      avgPct: 85,
      results: 3,
      outcomes: [{ outcome: "Contracts", pct: 90 }],
    },
  ]);
  assert.equal(plan.length, 1);
  assert.match(plan[0].reason, /Trial balance/);
  assert.equal(plan[0].rank, 1);
  assert.equal(p.nextDifficulty([90, 88, 92], "easy").difficulty, "medium");
  assert.equal(p.nextDifficulty([30, 40], "hard").difficulty, "medium");
  assert.equal(p.nextDifficulty([90], "easy").change, "hold");
  assert.equal(p.nextDifficulty([95, 95], "hard").difficulty, "hard");
  const alt = p.alternativeResources(
    [
      { ref: "a", title: "A", format: "video", unitId: "u1" },
      { ref: "b", title: "B", format: "reading", unitId: "u1" },
      { ref: "c", title: "C", format: "video", unitId: "u1" },
    ],
    [{ ref: "a", format: "video", scorePct: 30 }],
    "u1",
  );
  assert.equal(alt[0].ref, "b");
  assert.equal(
    alt.some((x) => x.ref === "a"),
    false,
  );
});
test("PATH018/020 revision diff, impact and analytics", () => {
  const a: p.PathSnapshot = {
    title: "A",
    description: null,
    isPublished: true,
    steps: [
      { unitId: "u1", order: 1, isOptional: false },
      { unitId: "u2", order: 2, isOptional: false },
    ],
  };
  const b: p.PathSnapshot = {
    title: "B",
    description: null,
    isPublished: true,
    steps: [
      { unitId: "u2", order: 1, isOptional: true },
      { unitId: "u3", order: 2, isOptional: false },
    ],
  };
  const d = p.diffPath(a, b);
  assert.ok(d.includes("Removed step u1"));
  assert.ok(d.includes("Added step u3"));
  assert.ok(d.includes("Step u2 is now optional"));
  assert.equal(
    p.revisionImpact([{ studentId: "x", completedUnitIds: ["u1"] }], a, b).learnersWhoLoseProgress,
    1,
  );
  assert.equal(p.revisionProblem("x"), "Give a short reason for the change (5+ characters).");
  const an = p.pathAnalytics(
    steps,
    [
      {
        studentId: "a",
        completedUnitIds: ["u1", "u2"],
        lastActiveAt: now,
        startedAt: new Date("2026-11-01T00:00:00Z"),
        finishedAt: new Date("2026-11-05T00:00:00Z"),
      },
      {
        studentId: "b",
        completedUnitIds: ["u1"],
        lastActiveAt: new Date("2026-10-01T00:00:00Z"),
        startedAt: now,
        finishedAt: null,
      },
    ],
    now,
  );
  assert.equal(an.completionPct, 50);
  assert.equal(an.avgDaysToFinish, 4);
  assert.equal(an.stalled, 1);
  assert.equal(an.biggestDropOff?.unitId, "u2");
});
test("PATH015/017/024/025 goals, certificates and access options", () => {
  assert.equal(p.goalProblem({ title: "x" }, now), "Give your goal a short title.");
  const gp = p.goalProgress(
    { targetUnitIds: ["u1", "u2"], targetDate: new Date("2026-12-08T00:00:00Z") },
    ["u1"],
    now,
  );
  assert.equal(gp.pct, 50);
  assert.equal(gp.daysLeft, 30);
  assert.equal(gp.onTrack, true);
  assert.equal(
    p.certificateEligibility({
      complete: false,
      mandatoryDone: 1,
      mandatoryTotal: 3,
      certificateOnCompletion: true,
      alreadyIssued: false,
    }).eligible,
    false,
  );
  assert.equal(
    p.certificateEligibility({
      complete: true,
      mandatoryDone: 3,
      mandatoryTotal: 3,
      certificateOnCompletion: true,
      alreadyIssued: false,
    }).eligible,
    true,
  );
  assert.equal(
    p.certificateEligibility({
      complete: true,
      mandatoryDone: 3,
      mandatoryTotal: 3,
      certificateOnCompletion: false,
      alreadyIssued: false,
    }).eligible,
    false,
  );
  assert.equal(p.accessOptionsProblem({ foo: 1 })?.startsWith("Unknown"), true);
  assert.equal(
    p.accessOptionsProblem({ extraTimeMultiplier: 5 }),
    "Extra time multiplier is 1 to 3.",
  );
  const e = p.effectiveAccess(
    { extraTimeMultiplier: 1.25 },
    { captions: true, fontSize: "large" },
    50,
  );
  assert.equal(e.extraTimeMultiplier, 1.5);
  assert.equal(e.captionsRequired, true);
  assert.equal(e.largePrint, true);
  assert.equal(p.certCode("abcd1234", "stud9876", 35), "PC-12349876-000Z");
});
