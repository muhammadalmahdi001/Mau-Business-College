// Batch A6b — CRS008/010/027/031/038/041/042 rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mappingProblem,
  unitChangeProblem,
  normaliseDescription,
  mappingFilter,
  describeMapping,
} from "../src/lib/course-mapping.ts";
import {
  weightsChangeProblem,
  cleanWeights,
  uncountedCategories,
  WEIGHTS_LOCKED_MESSAGE,
} from "../src/lib/grading-config.ts";
import {
  sortAnnouncements,
  pinProblem,
  postingProblem,
  isPinned,
} from "../src/lib/course-announcements.ts";
import { percentOf, countCompleted, completionBuckets } from "../src/lib/course-progress.ts";
import {
  settingProblems,
  evaluationState,
  submissionBlock,
  summarise,
  DEFAULT_SETTING,
} from "../src/lib/course-evaluation.ts";
import { pathStepProblems, publishProblems, canReadPath } from "../src/lib/learning-path-rules.ts";

const now = new Date("2026-10-17T09:00:00Z");
const empty = {
  activeEnrolments: 0,
  assessments: 0,
  assignments: 0,
  attendanceRecords: 0,
  timetableEntries: 0,
  liveClasses: 0,
  modules: 0,
};

// ---- CRS008 / CRS010
test("mapping: unknown unit, withdrawn programme, unknown trainer", () => {
  const unit = {
    id: "u1",
    code: "BUS101",
    programme: { id: "p1", name: "Business", approvalStatus: "accredited" },
  };
  assert.equal(mappingProblem(null, null), "That unit does not exist.");
  assert.match(
    mappingProblem(
      { ...unit, programme: { ...unit.programme, approvalStatus: "withdrawn" } },
      null,
    )!,
    /withdrawn/,
  );
  assert.equal(mappingProblem(unit, false), "That trainer profile does not exist.");
  assert.equal(mappingProblem(unit, true), null);
  assert.equal(mappingProblem(unit, null), null);
});

test("unit change: allowed when nothing depends on the course, blocked otherwise, no-op when unchanged", () => {
  assert.equal(unitChangeProblem("u1", "u2", empty), null);
  assert.equal(unitChangeProblem("u1", "u1", { ...empty, activeEnrolments: 5 }), null);
  assert.equal(unitChangeProblem("u1", undefined, { ...empty, activeEnrolments: 5 }), null);
  const msg = unitChangeProblem("u1", "u2", {
    ...empty,
    activeEnrolments: 1,
    timetableEntries: 2,
    liveClasses: 1,
  })!;
  assert.match(msg, /1 active enrolment,/);
  assert.match(msg, /2 timetable entries/);
  assert.match(msg, /1 live class\b/);
});

test("description: trimmed, blank clears it, undefined leaves it alone", () => {
  assert.equal(normaliseDescription("  Intro to costing  "), "Intro to costing");
  assert.equal(normaliseDescription("   "), null);
  assert.equal(normaliseDescription(""), null);
  assert.equal(normaliseDescription(null), null);
  assert.equal(normaliseDescription(undefined), undefined);
});

test("mapping filter and description of the programme → unit → course path", () => {
  assert.deepEqual(mappingFilter({}), {});
  assert.deepEqual(mappingFilter({ programmeId: "p1" }), { unit: { programmeId: "p1" } });
  assert.deepEqual(mappingFilter({ programmeId: "p1", unitId: "u1" }), {
    unitId: "u1",
    unit: { programmeId: "p1" },
  });
  assert.deepEqual(mappingFilter({ programmeId: ["x"], unitId: 3 }), {});
  assert.equal(
    describeMapping({
      unit: { id: "u", code: "C", title: "T", semester: 2, programme: { id: "p", name: "P" } },
    }).programmeName,
    "P",
  );
});

// ---- CRS027
test("weights: locked once results are approved or the course is archived", () => {
  assert.equal(weightsChangeProblem({ approvedAssessments: 0 }), null);
  assert.equal(weightsChangeProblem({ approvedAssessments: 1 }), WEIGHTS_LOCKED_MESSAGE);
  assert.match(weightsChangeProblem({ approvedAssessments: 0, archivedAt: now })!, /archived/);
});

test("weights: rounded to 2 dp and zero entries dropped", () => {
  assert.deepEqual(
    cleanWeights([
      { category: "CAT", weightPercent: 33.333333 },
      { category: "FINAL_EXAM", weightPercent: 66.666667 },
      { category: "PROJECT", weightPercent: 0 },
    ]),
    [
      { category: "CAT", weightPercent: 33.33 },
      { category: "FINAL_EXAM", weightPercent: 66.67 },
    ],
  );
});

test("weights: graded categories with no weight are flagged only once weights exist", () => {
  assert.deepEqual(uncountedCategories(["CAT", "PROJECT", "CAT"], { CAT: 40, FINAL_EXAM: 60 }), [
    "PROJECT",
  ]);
  assert.deepEqual(uncountedCategories(["CAT", "PROJECT"], {}), []);
  assert.deepEqual(uncountedCategories(["CAT"], { CAT: 100 }), []);
});

// ---- CRS031
test("announcements: pinned first, then urgency, then newest", () => {
  const list = [
    { id: "old", importance: "normal", createdAt: "2026-10-01T00:00:00Z" },
    { id: "new", importance: "normal", createdAt: "2026-10-15T00:00:00Z" },
    {
      id: "pinNormal",
      importance: "normal",
      createdAt: "2026-10-02T00:00:00Z",
      pinnedUntil: "2026-12-01T00:00:00Z",
    },
    {
      id: "pinUrgent",
      importance: "urgent",
      createdAt: "2026-09-01T00:00:00Z",
      pinnedUntil: "2026-12-01T00:00:00Z",
    },
    {
      id: "expiredPin",
      importance: "high",
      createdAt: "2026-10-16T00:00:00Z",
      pinnedUntil: "2026-10-10T00:00:00Z",
    },
  ];
  assert.deepEqual(
    sortAnnouncements(list, now).map((x) => x.id),
    ["pinUrgent", "pinNormal", "expiredPin", "new", "old"],
  );
  assert.equal(list[0].id, "old", "input is not mutated");
  assert.equal(isPinned({ pinnedUntil: "2026-10-10T00:00:00Z" }, now), false);
});

test("announcements: pin must be future and within a year; archived course refused", () => {
  assert.equal(pinProblem(null, now), null);
  assert.equal(pinProblem(undefined, now), null);
  assert.match(pinProblem(new Date("2026-10-01T00:00:00Z"), now)!, /future/);
  assert.match(pinProblem(new Date("2028-01-01T00:00:00Z"), now)!, /year/);
  assert.equal(pinProblem(new Date("2026-11-01T00:00:00Z"), now), null);
  assert.equal(postingProblem(null)?.status, 404);
  assert.equal(postingProblem({ archivedAt: now })?.status, 409);
  assert.equal(postingProblem({ archivedAt: null }), null);
});

// ---- CRS038
test("progress: percentage never exceeds 100 and is null with nothing to complete", () => {
  assert.equal(percentOf(3, 4), 75);
  assert.equal(percentOf(5, 4), 100);
  assert.equal(percentOf(0, 4), 0);
  assert.equal(percentOf(1, 0), null);
  assert.equal(percentOf(1, 3), 33.3);
});

test("progress: completions of lessons since unpublished are not counted", () => {
  const published = new Set(["a", "b", "c"]);
  assert.equal(countCompleted(["a", "b", "x", "y", "a"], published), 2);
  assert.equal(percentOf(countCompleted(["a", "b", "c", "gone"], published), published.size), 100);
});

test("progress: every percentage lands in exactly one bucket", () => {
  const pcts = [0, 0.01, 25, 25.004, 26, 50, 50.01, 75, 75.5, 99.99, 100, 100];
  const buckets = completionBuckets(pcts);
  assert.equal(
    buckets.reduce((n, b) => n + b.students, 0),
    pcts.length,
  );
  assert.deepEqual(
    buckets.map((b) => b.students),
    [1, 2, 3, 2, 2, 2],
  );
  assert.equal(buckets.find((b) => b.label === "100%")!.students, 2);
  assert.equal(buckets.find((b) => b.label === "0%")!.students, 1);
});

// ---- CRS041
test("evaluation settings: window and minimum responses are validated", () => {
  assert.deepEqual(settingProblems(DEFAULT_SETTING, {}), []);
  assert.match(
    settingProblems(DEFAULT_SETTING, {
      opensAt: new Date("2026-11-02T00:00:00Z"),
      closesAt: new Date("2026-11-01T00:00:00Z"),
    })[0],
    /close after/,
  );
  assert.match(settingProblems(DEFAULT_SETTING, { minResponses: 0 })[0], /1 to 50/);
  assert.match(settingProblems(DEFAULT_SETTING, { minResponses: 2.5 })[0], /1 to 50/);
  // a change is judged against the existing window, not on its own
  assert.equal(
    settingProblems(
      { ...DEFAULT_SETTING, closesAt: new Date("2026-11-01T00:00:00Z") },
      { opensAt: new Date("2026-12-01T00:00:00Z") },
    ).length,
    1,
  );
});

test("evaluation state: off, not yet open, closed, open", () => {
  assert.equal(evaluationState({ ...DEFAULT_SETTING, enabled: false }, now).open, false);
  assert.match(
    evaluationState({ ...DEFAULT_SETTING, opensAt: new Date("2026-11-01T00:00:00Z") }, now).reason!,
    /opens on 2026-11-01/,
  );
  assert.match(
    evaluationState({ ...DEFAULT_SETTING, closesAt: new Date("2026-10-01T00:00:00Z") }, now)
      .reason!,
    /closed on 2026-10-01/,
  );
  assert.equal(evaluationState(DEFAULT_SETTING, now).open, true);
});

test("evaluation submission: closed, trainer question off, no trainer, comments off, too long, duplicate", () => {
  const ctx = { hasTrainer: true, alreadySubmitted: false };
  assert.equal(
    submissionBlock({ ...DEFAULT_SETTING, enabled: false }, now, { type: "course" }, ctx)?.status,
    403,
  );
  assert.equal(
    submissionBlock({ ...DEFAULT_SETTING, askTrainerRating: false }, now, { type: "trainer" }, ctx)
      ?.status,
    400,
  );
  assert.match(
    submissionBlock(DEFAULT_SETTING, now, { type: "trainer" }, { ...ctx, hasTrainer: false })!
      .message,
    /no trainer/,
  );
  assert.equal(
    submissionBlock(
      { ...DEFAULT_SETTING, allowComments: false },
      now,
      { type: "course", comment: "hi" },
      ctx,
    )?.status,
    400,
  );
  assert.equal(
    submissionBlock(DEFAULT_SETTING, now, { type: "course", comment: "x".repeat(2001) }, ctx)
      ?.status,
    400,
  );
  assert.equal(
    submissionBlock(DEFAULT_SETTING, now, { type: "course" }, { ...ctx, alreadySubmitted: true })
      ?.status,
    409,
  );
  assert.equal(
    submissionBlock(DEFAULT_SETTING, now, { type: "course", comment: "good" }, ctx),
    null,
  );
  // a switched-off question does not stop comment-less course ratings
  assert.equal(
    submissionBlock({ ...DEFAULT_SETTING, askTrainerRating: false }, now, { type: "course" }, ctx),
    null,
  );
});

test("evaluation summary: hidden below the minimum, otherwise averaged with a distribution and sorted comments", () => {
  const rows = [
    { rating: 5, comment: "zebra" },
    { rating: 4, comment: "apple" },
    { rating: 4, comment: null },
  ];
  const hidden = summarise(rows, 4);
  assert.equal(hidden.suppressed, true);
  assert.equal(hidden.count, 3);
  assert.equal(hidden.average, null);
  assert.deepEqual(hidden.comments, []);
  const shown = summarise(rows, 3);
  assert.equal(shown.suppressed, false);
  assert.equal(shown.average, 4.33);
  assert.deepEqual(shown.distribution, { 1: 0, 2: 0, 3: 0, 4: 2, 5: 1 });
  assert.deepEqual(shown.comments, ["apple", "zebra"]);
  assert.equal(summarise([], 1).average, null);
});

// ---- CRS042
const units = [
  { id: "a", code: "BUS101", programmeId: "p", prerequisiteUnitIds: [] },
  { id: "b", code: "BUS201", programmeId: "p", prerequisiteUnitIds: ["a"] },
  { id: "c", code: "BUS301", programmeId: "p", prerequisiteUnitIds: ["b"] },
  { id: "z", code: "ICT101", programmeId: "other", prerequisiteUnitIds: [] },
];

test("learning path: valid order passes; prerequisite order, duplicates, foreign and unknown units fail", () => {
  assert.deepEqual(
    pathStepProblems([{ unitId: "a" }, { unitId: "b" }, { unitId: "c" }], units, "p"),
    [],
  );
  assert.deepEqual(pathStepProblems([{ unitId: "b" }, { unitId: "a" }], units, "p"), [
    "BUS201 is listed before its prerequisite BUS101.",
  ]);
  assert.deepEqual(pathStepProblems([{ unitId: "a" }, { unitId: "a" }], units, "p"), [
    "BUS101 appears more than once.",
  ]);
  assert.deepEqual(pathStepProblems([{ unitId: "z" }], units, "p"), [
    "ICT101 does not belong to this programme.",
  ]);
  assert.deepEqual(pathStepProblems([{ unitId: "nope" }], units, "p"), [
    "A step refers to a unit that does not exist.",
  ]);
  // a prerequisite outside the path does not constrain the order
  assert.deepEqual(pathStepProblems([{ unitId: "c" }, { unitId: "a" }], units, "p"), []);
});

test("learning path: at least one required step; publish needs steps and rechecks order", () => {
  assert.deepEqual(pathStepProblems([{ unitId: "a", isOptional: true }], units, "p"), [
    "At least one step must be required.",
  ]);
  assert.deepEqual(
    pathStepProblems([{ unitId: "a", isOptional: true }, { unitId: "b" }], units, "p"),
    [],
  );
  assert.deepEqual(publishProblems([], units, "p"), [
    "A path needs at least one step before it can be published.",
  ]);
  assert.equal(publishProblems([{ unitId: "b" }, { unitId: "a" }], units, "p").length, 1);
  assert.deepEqual(publishProblems([{ unitId: "a" }, { unitId: "b" }], units, "p"), []);
});

test("learning path: drafts are readable by staff only", () => {
  assert.equal(canReadPath("STUDENT", false), false);
  assert.equal(canReadPath("EMPLOYER", false), false);
  assert.equal(canReadPath("STUDENT", true), true);
  assert.equal(canReadPath("PROGRAMME_COORDINATOR", false), true);
});
