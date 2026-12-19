import test from "node:test";
import assert from "node:assert/strict";
import {
  cellFor,
  passFlag,
  stateCounts,
  topAndBottom,
  parseMarksImport,
  breakdownForStudent,
  resultExtras,
  safeFileName,
  MAX_IMPORT_ROWS,
} from "../src/lib/gradebook-rules.js";
import {
  entriesForStudent,
  finalCourseGrade,
  type FinalAssessment,
  type FinalAssignment,
} from "../src/lib/course-final-grade.js";
import { toCsv } from "../src/lib/quiz-engine.js";

const NOW = new Date("2026-10-20T10:00:00Z");

test("a missed past-due item counts as zero in the overall (GRD011/GRD013)", () => {
  const c = cellFor({ totalMarks: 50, score: null, submitted: false, isPastDue: true });
  assert.equal(c.state, "MISSING");
  assert.deepEqual(c.entry, { earned: 0, possible: 50 });
});

test("work not yet due, or handed in and unmarked, is left out of the overall", () => {
  assert.equal(
    cellFor({ totalMarks: 50, score: null, submitted: false, isPastDue: false }).entry,
    null,
  );
  const w = cellFor({ totalMarks: 50, score: null, submitted: true, isPastDue: true });
  assert.equal(w.state, "AWAITING");
  assert.equal(w.entry, null);
});

test("a held grade is shown to staff but not counted in the overall", () => {
  const c = cellFor({ totalMarks: 20, score: 18, submitted: true, isPastDue: true, held: true });
  assert.equal(c.state, "GRADED");
  assert.equal(c.percent, 90);
  assert.equal(c.entry, null);
});

test("competency-based work shows its result and never becomes a percentage (GRD007)", () => {
  const base = {
    totalMarks: 0,
    score: null,
    submitted: true,
    isPastDue: true,
    competencyBased: true,
  } as const;
  assert.equal(cellFor({ ...base, competencyResult: "COMPETENT" }).state, "COMPETENT");
  assert.equal(
    cellFor({ ...base, competencyResult: "NOT_YET_COMPETENT" }).state,
    "NOT_YET_COMPETENT",
  );
  const waiting = cellFor({ ...base, competencyResult: null });
  assert.equal(waiting.state, "AWAITING");
  assert.equal(waiting.entry, null);
  const absent = cellFor({ ...base, submitted: false, competencyResult: null });
  assert.equal(absent.state, "MISSING");
  assert.equal(absent.entry, null); // missing, but it adds no zero: the final grade leaves competency work out too
});

test("a score above the total is capped for the overall, as in grade finalization", () => {
  assert.deepEqual(cellFor({ totalMarks: 10, score: 12, submitted: true, isPastDue: true }).entry, {
    earned: 10,
    possible: 10,
  });
});

test("pass / fail at the pass mark (GRD008)", () => {
  assert.equal(passFlag(40, 40), true);
  assert.equal(passFlag(39.9, 40), false);
  assert.equal(passFlag(null, 40), null);
  assert.equal(passFlag(Number.NaN, 40), null);
});

test("the gradebook overall equals the recorded final grade for the same work (GRD011)", () => {
  // Same data seen two ways: as gradebook cells, and as the inputs grade finalization reads.
  const assessments: FinalAssessment[] = [
    {
      category: "CAT",
      totalMarks: 20,
      gradingMethod: "HIGHEST",
      submissions: [{ studentUserId: "s1", score: 15, submittedAt: new Date("2026-09-01") }],
    },
    { category: "FINAL_EXAM", totalMarks: 100, gradingMethod: "HIGHEST", submissions: [] }, // never sat
  ];
  const assignments: FinalAssignment[] = [
    {
      category: "ASSIGNMENT",
      totalMarks: 50,
      dueAt: new Date("2026-10-01"),
      competencyBased: false,
      released: true,
      submissions: [{ studentUserId: "s1", score: 40 }],
    },
    {
      category: "ASSIGNMENT",
      totalMarks: 30,
      dueAt: new Date("2026-10-02"),
      competencyBased: false,
      released: true,
      submissions: [],
    }, // missed
    {
      category: "PRACTICAL",
      totalMarks: 0,
      dueAt: new Date("2026-10-03"),
      competencyBased: true,
      released: true,
      submissions: [{ studentUserId: "s1", score: null }],
    },
  ];
  const fromFinal = entriesForStudent("s1", assessments, assignments, NOW);
  const fromCells = [
    cellFor({ totalMarks: 20, score: 15, submitted: true, isPastDue: true }),
    cellFor({ totalMarks: 100, score: null, submitted: false, isPastDue: true }),
    cellFor({ totalMarks: 50, score: 40, submitted: true, isPastDue: true }),
    cellFor({ totalMarks: 30, score: null, submitted: false, isPastDue: true }),
    cellFor({
      totalMarks: 0,
      score: null,
      submitted: true,
      isPastDue: true,
      competencyBased: true,
      competencyResult: "COMPETENT",
    }),
  ];
  const categories = ["CAT", "FINAL_EXAM", "ASSIGNMENT", "ASSIGNMENT", "PRACTICAL"];
  const gbEntries = fromCells.flatMap((c, i) =>
    c.entry ? [{ category: categories[i], ...c.entry }] : [],
  );
  assert.deepEqual(gbEntries, fromFinal);
  for (const weights of [{}, { CAT: 20, FINAL_EXAM: 50, ASSIGNMENT: 30 }]) {
    assert.deepEqual(finalCourseGrade(gbEntries, weights), finalCourseGrade(fromFinal, weights));
  }
  // The skipped final exam really does pull the grade down: 55/200 marks without weights.
  assert.equal(finalCourseGrade(gbEntries, {})?.percent, 27.5);
});

test("state counts and top/bottom lists", () => {
  assert.deepEqual(stateCounts(["GRADED", "MISSING", "GRADED", undefined]), {
    GRADED: 2,
    MISSING: 1,
  });
  const tb = topAndBottom(["a", "b", "c", "d"], 3);
  assert.deepEqual(tb.top, ["a", "b", "c"]);
  assert.deepEqual(tb.bottom, ["d"]); // nobody appears in both lists
  assert.deepEqual(topAndBottom(["a"], 3), { top: ["a"], bottom: [] });
  assert.deepEqual(topAndBottom(["a", "b", "c", "d", "e", "f", "g"], 3).bottom, ["g", "f", "e"]);
});

const roster = new Map([
  ["s001", "u1"],
  ["s002", "u2"],
  ["s003", "u3"],
]);

test("marks import: valid rows, bad rows and duplicates are all reported (GRD019)", () => {
  const t = [
    ["Student_Number", "Score", "Feedback"],
    ["S001", "17.456", "good"],
    ["S002", "", ""],
    ["S001", "10", ""],
    ["X9", "5", ""],
    ["S003", "21", ""],
  ];
  const r = parseMarksImport(t, { totalMarks: 20, byNumber: roster });
  assert.equal(r.headerError, null);
  assert.deepEqual(
    r.good.map((g) => [g.userId, g.score, g.feedback]),
    [["u1", 17.46, "good"]],
  );
  assert.deepEqual(
    r.errors.map((e) => e.row),
    [3, 4, 5, 6],
  );
});

test("marks import: a missing column is a header error, and a file over the cap is flagged, not silently cut", () => {
  assert.match(
    parseMarksImport([["id", "mark"]], { totalMarks: 10, byNumber: roster }).headerError ?? "",
    /student_number and score/,
  );
  const rows = [
    ["student_number", "score"],
    ...Array.from({ length: MAX_IMPORT_ROWS + 5 }, () => ["s001", "1"]),
  ];
  const r = parseMarksImport(rows, { totalMarks: 10, byNumber: roster });
  assert.ok(r.errors.some((e) => /at most 1000/.test(e.message)));
  assert.equal(r.rows, MAX_IMPORT_ROWS + 5);
});

test("student result extras: percentage, letter and pass/fail (GRD005, GRD008)", () => {
  assert.deepEqual(resultExtras(35, 50, 40), { percent: 70, letter: "A", passed: true });
  assert.deepEqual(resultExtras(15, 50, 40), { percent: 30, letter: "E", passed: false });
  assert.deepEqual(resultExtras(null, 50, 40), { percent: null, letter: null, passed: null });
  assert.deepEqual(resultExtras(5, 0, 40), { percent: null, letter: null, passed: null });
  assert.equal(
    resultExtras(19.96, 50, 40, [
      { min: 0, letter: "F" },
      { min: 39.9, letter: "P" },
    ]).letter,
    "P",
  ); // exact value decides the band, not the rounded one
});

test("rubric breakdown for the student is all-or-nothing (GRD026/GRD027)", () => {
  assert.deepEqual(breakdownForStudent([{ name: "Safety", score: 4, maxMarks: 5 }]), [
    { name: "Safety", score: 4, maxMarks: 5 },
  ]);
  assert.equal(breakdownForStudent(null), null);
  assert.equal(breakdownForStudent([]), null);
  assert.equal(breakdownForStudent([{ name: "A", score: 1, maxMarks: 2 }, { name: "B" }]), null);
});

test("file names are header-safe (GRD023)", () => {
  assert.equal(safeFileName("result-S001/../x", "html"), "result-S001-..-x.html");
  assert.equal(safeFileName("Ünïcode – name", "csv"), "n-code-name.csv");
  assert.equal(safeFileName("", "csv"), "report.csv");
});

test("CSV export neutralises tab- and CR-led formulas as well as = + - @ (GRD023)", () => {
  const out = toCsv([["=SUM(A1)", "+1+1", "\t=1", "\r=1", "-5", "plain"]]);
  assert.match(out, /^'=SUM\(A1\),'\+1\+1,/);
  assert.ok(out.includes("'\t=1"));
  assert.ok(out.includes("-5,plain"), "plain negative numbers stay numbers");
});
