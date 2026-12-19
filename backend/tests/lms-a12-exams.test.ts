// A12 — pure rules behind the examination / question-bank services (no database).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  approvalProblem,
  blueprintCoverage,
  blueprintProblem,
  checkBankQuestion,
  distributionTotalsProblem,
  drawBlueprintPaper,
  normaliseTags,
  observedDifficulty,
  type PoolQuestion,
} from "../src/lib/question-bank-rules.js";
import {
  appealDecisionProblem,
  appealProblem,
  assessmentProblem,
  buildBoardCsv,
  csvCell,
  markProblem,
  markerSlotProblem,
  needsModeration,
  round2,
  cleanDimension,
} from "../src/lib/exam-rules.js";

test("question bank: validation, tags, self-approval", () => {
  assert.ok(normaliseTags([" Algebra ", "algebra", "B"]).length === 2);
  const bad = checkBankQuestion({
    type: "mcq",
    prompt: "ab",
    options: ["a", "b"],
    correctAnswer: "a",
    marks: 1,
  });
  assert.equal(bad.ok, false);
  const q = {
    id: "q",
    createdById: "u1",
    approvedById: null,
    archivedAt: null,
    type: "mcq",
    prompt: "Pick the variable.",
    options: ["x", "y"],
    correctAnswer: "x",
    marks: 1,
  } as never;
  assert.ok(
    approvalProblem(q, { id: "u1", role: "EXAMINATION_OFFICER" }),
    "author cannot approve own question",
  );
  assert.equal(approvalProblem(q, { id: "u2", role: "EXAMINATION_OFFICER" }), null);
  assert.ok(
    approvalProblem({ ...(q as object), archivedAt: new Date() } as never, {
      id: "u2",
      role: "EXAMINATION_OFFICER",
    }),
    "retired question cannot be approved",
  );
});

test("blueprint: zero counts kept, distributions must agree, paper is drawn exactly", () => {
  const b = {
    rememberCount: 1,
    understandCount: 1,
    applyCount: 0,
    analyzeCount: 0,
    evaluateCount: 0,
    difficultyMix: { easy: 1, medium: 1, hard: 0 },
  };
  assert.equal(distributionTotalsProblem(b), null);
  assert.ok(distributionTotalsProblem({ ...b, difficultyMix: { easy: 3, medium: 1, hard: 0 } }));
  assert.ok(
    blueprintProblem(
      { totalMarks: 10, passMarks: 20 },
      { totalMarks: 10, passMarks: 20, durationMinutes: 60 },
    ),
  );
  const pool: PoolQuestion[] = [
    {
      id: "a",
      difficulty: "easy",
      topic: null,
      learningOutcomeId: null,
      bloom: "remember",
      marks: 1,
    },
    {
      id: "b",
      difficulty: "medium",
      topic: null,
      learningOutcomeId: null,
      bloom: "understand",
      marks: 1,
    },
    {
      id: "c",
      difficulty: "hard",
      topic: null,
      learningOutcomeId: null,
      bloom: "understand",
      marks: 1,
    },
  ];
  assert.equal(blueprintCoverage(b, pool).ready, true);
  const r = drawBlueprintPaper(b, pool, "s");
  assert.ok(
    r.ok &&
      r.picked
        .map((p) => p.id)
        .sort()
        .join() === "a,b",
  );
  assert.equal(drawBlueprintPaper(b, pool.slice(1), "s").ok, false);
  assert.equal(observedDifficulty(1, 2).label, null, "too few responses to judge difficulty");
});

test("assessment configuration, marks, double marking, moderation", () => {
  const now = new Date("2026-10-20T08:00:00Z");
  assert.ok(
    assessmentProblem(
      { type: "FINAL_EXAM", title: "Final", totalMarks: 100, scheduledAt: new Date("2026-01-01") },
      { now, creating: true },
    ),
    "past sitting refused",
  );
  assert.equal(
    markProblem(-1, 10) !== null && markProblem(11, 10) !== null && markProblem(10, 10) === null,
    true,
  );
  assert.ok(
    markerSlotProblem([{ markerNumber: 1, markerId: "m1" }], 2, "m1", "TRAINER"),
    "same person cannot be both markers",
  );
  assert.equal(needsModeration(40, 60, 100), true);
  assert.equal(needsModeration(40, 50, 100), false);
  assert.equal(round2(1.234), 1.23);
  assert.equal(cleanDimension("abc"), undefined);
});

test("board export guards against spreadsheet formulas", () => {
  assert.equal(csvCell("=HYPERLINK(1)").startsWith("'="), true);
  const csv = buildBoardCsv(
    [
      {
        studentNumber: "S2",
        studentName: "=Bad",
        score: 50,
        totalMarks: 100,
        moderated: false,
        amended: true,
        integrityFlag: false,
      },
      {
        studentNumber: "S1",
        studentName: "Ann",
        score: null,
        totalMarks: 100,
        moderated: false,
        amended: false,
        integrityFlag: false,
      },
    ],
    50,
  );
  const lines = csv.trim().split("\n");
  assert.ok(
    lines[1].startsWith("S1") && lines[1].includes("ungraded") && lines[2].includes("pass"),
  );
});

test("exam appeals: window, duplicates, decision rules", () => {
  const now = new Date("2026-10-20T08:00:00Z");
  const base = {
    resultsPublished: true,
    publishedAt: new Date("2026-10-15T00:00:00Z"),
    now,
    hasOpenAppeal: false,
    ownsSubmission: true,
  };
  assert.equal(appealProblem(base), null);
  assert.ok(appealProblem({ ...base, resultsPublished: false }));
  assert.ok(appealProblem({ ...base, publishedAt: new Date("2026-08-01") }));
  assert.ok(appealProblem({ ...base, hasOpenAppeal: true }));
  assert.ok(
    appealDecisionProblem(
      { outcome: "upheld", decision: "Re-marked", proposedScore: null },
      { totalMarks: 100, currentScore: 40 },
    ),
  );
  assert.equal(
    appealDecisionProblem(
      { outcome: "dismissed", decision: "No error found" },
      { totalMarks: 100, currentScore: 40 },
    ),
    null,
  );
});
