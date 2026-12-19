import test from "node:test";
import assert from "node:assert/strict";
import {
  bestRecords,
  cohortGaps,
  competencyCompletion,
  competencyNameProblem,
  earned,
  evidenceSufficiency,
  isAchieved,
  levelRank,
  mergeAward,
  outcomeAttainment,
  outcomeCodeProblem,
  programmeCoverage,
  questionMapProblem,
  reviewProblem,
  scopedUnitMapping,
  unitCoverage,
  unitsOutsideProgramme,
} from "../src/lib/curriculum-coverage.ts";

test("levels rank developing < competent < advanced; achieved means competent or above", () => {
  assert.deepEqual(
    ["developing", "competent", "advanced", "x", null].map(levelRank),
    [1, 2, 3, 0, 0],
  );
  assert.deepEqual(["developing", "competent", "advanced"].map(isAchieved), [false, true, true]);
});

test("mergeAward never lowers a level already awarded", () => {
  assert.equal(mergeAward("advanced", "competent"), "advanced");
  assert.equal(mergeAward("competent", "advanced"), "advanced");
  assert.equal(mergeAward("developing", "competent"), "competent");
  assert.equal(mergeAward(null, "competent"), "competent");
});

test("reviewProblem: only pending can be decided; a rejection needs a reason", () => {
  assert.equal(reviewProblem("pending", "accepted", undefined), null);
  assert.equal(
    reviewProblem("pending", "rejected", "  no  "),
    "Say why the evidence is not sufficient (at least 5 characters) so the student can fix it.",
  );
  assert.equal(reviewProblem("pending", "rejected", "Photo is unreadable"), null);
  assert.match(reviewProblem("accepted", "rejected", "changed my mind")!, /already accepted/);
});

test("competency names: required, unique per programme case-insensitively, renaming to own name is fine", () => {
  assert.equal(competencyNameProblem("a", []), "A competency needs a name.");
  assert.match(competencyNameProblem(" Welding ", ["welding"])!, /already has/);
  assert.equal(competencyNameProblem("Welding", ["Welding"], "Welding"), null);
  assert.equal(competencyNameProblem("Welding", ["Brazing"]), null);
});

test("unit mapping: admins replace the set; trainers only change their own units and cannot wipe others'", () => {
  assert.deepEqual(scopedUnitMapping(["a", "b"], ["c", "c"], null), { next: ["c"], rejected: [] });
  const mine = new Set(["b", "c"]);
  // trainer teaches b,c; current has a (not theirs) and b; they untick b and tick c
  assert.deepEqual(scopedUnitMapping(["a", "b"], ["c"], mine), { next: ["a", "c"], rejected: [] });
  // trainer tries to add unit d they don't teach
  assert.deepEqual(scopedUnitMapping(["a"], ["a", "d"], mine), { next: ["a"], rejected: ["d"] });
  // resubmitting a unit outside their scope that is already mapped is harmless
  assert.deepEqual(scopedUnitMapping(["a"], ["a"], mine).rejected, []);
  assert.deepEqual(
    unitsOutsideProgramme(
      ["u1", "u2", "u3"],
      new Map([
        ["u1", "p"],
        ["u2", "q"],
      ]),
      "p",
    ),
    ["u2", "u3"],
  );
});

const unit = (o: Record<string, unknown> = {}) =>
  ({
    id: "u",
    code: "U1",
    title: "T",
    outcomes: [],
    competencyIds: [],
    courseCount: 1,
    assessmentCount: 0,
    ...o,
  }) as Parameters<typeof unitCoverage>[0];

test("unit coverage: outcomes assessed vs not, percent, and plain-language gaps", () => {
  const c = unitCoverage(
    unit({
      outcomes: [
        { id: "o1", code: "LO1", description: "d", assessedQuestionCount: 3 },
        { id: "o2", code: "LO2", description: "d", assessedQuestionCount: 0 },
        { id: "o3", code: "LO3", description: "d", assessedQuestionCount: 0 },
        { id: "o4", code: "LO4", description: "d", assessedQuestionCount: 1 },
      ],
    }),
  );
  assert.deepEqual([c.outcomes, c.outcomesAssessed, c.outcomeCoveragePercent], [4, 2, 50]);
  assert.deepEqual(
    c.unassessedOutcomes.map((o) => o.code),
    ["LO2", "LO3"],
  );
  assert.deepEqual(c.gaps, [
    "2 of 4 outcomes have no question mapped to them.",
    "Not mapped to any competency.",
  ]);
  const empty = unitCoverage(unit({ courseCount: 0, competencyIds: ["c"] }));
  assert.equal(empty.outcomeCoveragePercent, null);
  assert.deepEqual(empty.gaps, ["No learning outcomes defined.", "No course delivers this unit."]);
});

test("programme coverage totals, competencies no unit teaches, units sorted by code", () => {
  const p = programmeCoverage(
    [
      unit({
        id: "b",
        code: "B",
        outcomes: [{ id: "1", code: "L", description: "", assessedQuestionCount: 1 }],
        competencyIds: ["c1"],
      }),
      unit({ id: "a", code: "A", competencyIds: ["c1"] }),
    ],
    [
      { id: "c1", name: "One" },
      { id: "c2", name: "Two" },
    ],
  );
  assert.deepEqual(
    p.units.map((u) => u.code),
    ["A", "B"],
  );
  assert.deepEqual(p.totals, {
    units: 2,
    unitsWithoutOutcomes: 1,
    outcomes: 1,
    outcomesAssessed: 1,
    outcomeCoveragePercent: 100,
    competencies: 2,
    competenciesWithoutUnits: 1,
    competencyCoveragePercent: 50,
  });
  assert.deepEqual(p.competenciesWithoutUnits, [{ id: "c2", name: "Two" }]);
});

const rec = (studentId: string, competencyId: string, level: string, t = true, i = false) => ({
  studentId,
  competencyId,
  level,
  trainerVerified: t,
  industryVerified: i,
});

test("bestRecords keeps one (the highest) level per student per competency", () => {
  const b = bestRecords([
    rec("s1", "c", "developing"),
    rec("s1", "c", "advanced"),
    rec("s1", "c", "competent"),
    rec("s2", "c", "developing"),
  ]);
  assert.deepEqual(b.map((r) => [r.studentId, r.level]).sort(), [
    ["s1", "advanced"],
    ["s2", "developing"],
  ]);
});

test("competency completion counts only the cohort, never exceeds 100%, and splits levels and verification", () => {
  const cohort = new Set(["s1", "s2", "s3", "s4"]);
  const out = competencyCompletion(
    [{ id: "c", name: "Weld" }],
    [
      rec("s1", "c", "advanced", true, true),
      rec("s1", "c", "competent"), // duplicate rows for s1
      rec("s2", "c", "competent", false),
      rec("s3", "c", "developing"),
      rec("gone", "c", "advanced"), // not in the cohort (graduated/withdrawn)
    ],
    cohort,
  )[0];
  assert.deepEqual(
    [out.advanced, out.competent, out.developing, out.notStarted, out.completedPercent],
    [1, 1, 1, 1, 50],
  );
  assert.deepEqual([out.trainerVerified, out.industryVerified], [1, 1]);
  assert.equal(
    competencyCompletion([{ id: "c", name: "x" }], [], new Set())[0].completedPercent,
    null,
  );
});

test("cohort gaps: untaught competencies are high severity; low completion is medium; healthy ones are not listed", () => {
  const cov = programmeCoverage(
    [unit({ competencyIds: ["a", "b"] })],
    [
      { id: "a", name: "A" },
      { id: "b", name: "B" },
      { id: "c", name: "C" },
    ],
  );
  const comp = competencyCompletion(
    [
      { id: "a", name: "A" },
      { id: "b", name: "B" },
      { id: "c", name: "C" },
    ],
    [rec("s1", "a", "competent"), rec("s2", "a", "competent"), rec("s1", "b", "developing")],
    new Set(["s1", "s2"]),
  );
  const gaps = cohortGaps(cov, comp, 50);
  assert.deepEqual(
    gaps.map((g) => [g.competencyId, g.severity]),
    [
      ["c", "high"],
      ["b", "medium"],
    ],
  );
  assert.match(gaps[1].reason, /Only 0% of 2 students/);
});

const suf = (o: Record<string, unknown>) =>
  ({
    studentId: "s",
    studentName: "S",
    competencyId: "c",
    competencyName: "C",
    level: "competent",
    trainerVerified: true,
    industryVerified: false,
    acceptedEvidence: 1,
    pendingEvidence: 0,
    ...o,
  }) as Parameters<typeof evidenceSufficiency>[0][number];

test("evidence sufficiency: needs trainer verification and enough accepted evidence; advanced needs more; developing is not reviewed", () => {
  const rows = evidenceSufficiency(
    [
      suf({}),
      suf({ studentId: "a", trainerVerified: false }),
      suf({ studentId: "b", acceptedEvidence: 0 }),
      suf({ studentId: "c", level: "advanced" }),
      suf({ studentId: "d", level: "advanced", industryVerified: true }),
      suf({ studentId: "e", level: "advanced", acceptedEvidence: 2 }),
      suf({ studentId: "f", level: "developing", acceptedEvidence: 0 }),
      suf({ studentId: "g", pendingEvidence: 2 }),
    ],
    1,
  );
  const by = Object.fromEntries(rows.map((r) => [r.studentId, r]));
  assert.equal(rows.length, 7);
  assert.equal(by.f, undefined);
  assert.deepEqual(
    [
      by.s.sufficient,
      by.a.sufficient,
      by.b.sufficient,
      by.c.sufficient,
      by.d.sufficient,
      by.e.sufficient,
      by.g.sufficient,
    ],
    [true, false, false, false, true, true, true],
  );
  assert.match(by.g.shortfalls.join(" "), /waiting for review/);
  assert.equal(evidenceSufficiency([suf({ acceptedEvidence: 1 })], 2)[0].sufficient, false);
});

test("earned marks: explicit marks (capped), else auto-marked, else unmarked", () => {
  const r = (o: Record<string, unknown>) =>
    ({
      studentId: "s",
      outcomeId: "o",
      questionMarks: 4,
      marksAwarded: null,
      isCorrect: null,
      ...o,
    }) as Parameters<typeof earned>[0];
  assert.equal(earned(r({ marksAwarded: 3 })), 3);
  assert.equal(earned(r({ marksAwarded: 9 })), 4);
  assert.equal(earned(r({ marksAwarded: -2 })), 0);
  assert.equal(earned(r({ isCorrect: true })), 4);
  assert.equal(earned(r({ isCorrect: false })), 0);
  assert.equal(earned(r({})), null);
});

test("outcome attainment: weighted average, students at/above the pass mark, unmarked excluded and counted", () => {
  const r = (
    studentId: string,
    outcomeId: string,
    got: number | null,
    max: number,
    isCorrect: boolean | null = null,
  ) => ({ studentId, outcomeId, questionMarks: max, marksAwarded: got, isCorrect });
  const [o1, o2, o3] = outcomeAttainment(
    ["o1", "o2", "o3"],
    [
      r("s1", "o1", 4, 4),
      r("s1", "o1", 1, 2), // s1 5/6
      r("s2", "o1", 1, 4),
      r("s2", "o1", null, 4), // s2 1/4, one unmarked
      r("s3", "o2", null, 2, true),
      r("s4", "o2", null, 2, false),
    ],
    50,
  );
  assert.deepEqual(
    [
      o1.students,
      o1.responses,
      o1.unmarked,
      o1.averagePercent,
      o1.attainedStudents,
      o1.attainedPercent,
    ],
    [2, 4, 1, 60, 1, 50],
  );
  assert.deepEqual([o2.averagePercent, o2.attainedPercent], [50, 50]);
  assert.deepEqual([o3.averagePercent, o3.attainedPercent, o3.students], [null, null, 0]);
});

test("outcome codes and question mapping rules", () => {
  assert.match(outcomeCodeProblem("bad code!", [])!, /short outcome code/);
  assert.match(outcomeCodeProblem("lo-1", ["LO-1"])!, /already has an outcome coded LO-1/);
  assert.equal(outcomeCodeProblem("LO-1", ["LO-1"], "LO-1"), null);
  assert.equal(outcomeCodeProblem("lo-2", ["LO-1"]), null);
  assert.equal(questionMapProblem("u1", "u1"), null);
  assert.equal(questionMapProblem("u1", null), null);
  assert.match(questionMapProblem("u1", "u2")!, /different unit/);
});
