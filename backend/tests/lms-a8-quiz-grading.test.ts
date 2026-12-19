import test from "node:test";
import assert from "node:assert/strict";
import { scoreQuizV2, settleBlankManual, type EngineQuestion } from "../src/lib/quiz-engine.ts";
import { canonicalMediaUrl, refreshMediaUrl, verifyMediaToken } from "../src/lib/signed-url.ts";
import {
  entriesForStudent,
  finalCourseGrade,
  type FinalAssessment,
  type FinalAssignment,
} from "../src/lib/course-final-grade.ts";

const q = (o: Partial<EngineQuestion> & { id: string }): EngineQuestion => ({
  type: "mcq",
  marks: 5,
  correctAnswer: "x",
  options: ["x", "y"],
  config: null,
  ...o,
});
const T = (s: string) => new Date(s);

// ---- a skipped hand-marked question is worth zero, not "waiting for a marker for ever"
test("blank essay: attempt settles at the objective marks instead of staying unmarked", () => {
  const qs = [q({ id: "a" }), q({ id: "b", type: "essay", correctAnswer: null, options: [] })];
  const r = scoreQuizV2(qs, [{ questionId: "a", answerGiven: "x" }], 10);
  assert.equal(r.score, null); // the engine itself still says "needs a human" (legacy parity)
  const s = settleBlankManual(r, qs, new Set(["a"]));
  assert.deepEqual(s.blankIds, ["b"]);
  assert.equal(s.score, 5);
});
test("answered essay: attempt still waits for the marker", () => {
  const qs = [q({ id: "a" }), q({ id: "b", type: "essay", correctAnswer: null, options: [] })];
  const r = scoreQuizV2(
    qs,
    [
      { questionId: "a", answerGiven: "x" },
      { questionId: "b", answerGiven: "my essay" },
    ],
    10,
  );
  const s = settleBlankManual(r, qs, new Set(["a", "b"]));
  assert.deepEqual(s.blankIds, []);
  assert.equal(s.score, null);
});
test("two essays, one answered one blank: still waits for the answered one", () => {
  const qs = [
    q({ id: "e1", type: "essay", correctAnswer: null, options: [] }),
    q({ id: "e2", type: "case_study", correctAnswer: null, options: [], config: { stem: "case" } }),
  ];
  const r = scoreQuizV2(qs, [{ questionId: "e1", answerGiven: "text" }], 10);
  const s = settleBlankManual(r, qs, new Set(["e1"]));
  assert.deepEqual(s.blankIds, ["e2"]);
  assert.equal(s.score, null);
});
test("fully objective quiz is unaffected by settleBlankManual", () => {
  const qs = [q({ id: "a" }), q({ id: "b" })];
  const r = scoreQuizV2(qs, [{ questionId: "a", answerGiven: "x" }], 10);
  assert.equal(r.score, 5);
  const s = settleBlankManual(r, qs, new Set(["a"]));
  assert.deepEqual(s.blankIds, []);
});
test("an all-blank attempt on an all-essay quiz scores zero", () => {
  const qs = [q({ id: "e1", type: "essay", correctAnswer: null, options: [] })];
  const r = scoreQuizV2(qs, [], 10);
  const s = settleBlankManual(r, qs, new Set());
  assert.equal(s.score, 0);
});

// ---- QZ media links survive past the signing window
test("question media: the expiring token is stripped on save and a fresh one is minted on delivery", () => {
  const stored = canonicalMediaUrl("/api/media/file/abc123?t=1700000000.deadbeef");
  assert.equal(stored, "/api/media/file/abc123");
  const fresh = refreshMediaUrl(stored)!;
  assert.match(fresh, /^\/api\/media\/file\/abc123\?t=\d+\./);
  const token = new URL(fresh, "http://x").searchParams.get("t");
  assert.equal(verifyMediaToken("abc123", token), true);
  assert.equal(verifyMediaToken("someone-else", token), false);
});
test("question media: external links pass through unchanged and empty stays empty", () => {
  assert.equal(canonicalMediaUrl("https://cdn.example.com/a.png"), "https://cdn.example.com/a.png");
  assert.equal(refreshMediaUrl("https://cdn.example.com/a.png"), "https://cdn.example.com/a.png");
  assert.equal(refreshMediaUrl(null), null);
  assert.equal(canonicalMediaUrl(""), null);
});

// ---- final unit grade follows the gradebook
const quiz = (
  category: string,
  totalMarks: number,
  subs: [string, number | null, string][],
  gradingMethod = "HIGHEST",
): FinalAssessment => ({
  category,
  totalMarks,
  gradingMethod,
  submissions: subs.map(([studentUserId, score, at]) => ({
    studentUserId,
    score,
    submittedAt: T(at),
  })),
});
const asg = (
  category: string,
  totalMarks: number,
  dueAt: string,
  subs: [string, number | null][],
  over: Partial<FinalAssignment> = {},
): FinalAssignment => ({
  category,
  totalMarks,
  dueAt: T(dueAt),
  competencyBased: false,
  released: true,
  submissions: subs.map(([studentUserId, score]) => ({ studentUserId, score })),
  ...over,
});
const NOW = T("2026-10-18T00:00:00Z");

test("final grade: a student who never sat the final exam gets zero for it, not a free pass", () => {
  const cat = quiz("CAT", 20, [["s1", 20, "2026-09-01T00:00:00Z"]]);
  const fin = quiz("FINAL_EXAM", 100, []);
  const g = finalCourseGrade(entriesForStudent("s1", [cat, fin], [], NOW), {});
  assert.equal(g!.percent, 16.7); // 20 / 120
  assert.equal(g!.letter, "E");
});
test("final grade: several attempts count once, by the assessment's grading method", () => {
  const best = quiz(
    "CAT",
    10,
    [
      ["s1", 4, "2026-09-01T00:00:00Z"],
      ["s1", 9, "2026-09-02T00:00:00Z"],
      ["s1", 6, "2026-09-03T00:00:00Z"],
    ],
    "HIGHEST",
  );
  assert.equal(finalCourseGrade(entriesForStudent("s1", [best], [], NOW), {})!.percent, 90);
  const avg = { ...best, gradingMethod: "AVERAGE" };
  assert.equal(finalCourseGrade(entriesForStudent("s1", [avg], [], NOW), {})!.percent, 63.3);
});
test("final grade: category weights are applied, as in the gradebook", () => {
  const cat = quiz("CAT", 20, [["s1", 20, "2026-09-01T00:00:00Z"]]); // 100%
  const fin = quiz("FINAL_EXAM", 100, [["s1", 50, "2026-10-01T00:00:00Z"]]); // 50%
  const entries = entriesForStudent("s1", [cat, fin], [], NOW);
  assert.equal(finalCourseGrade(entries, {})!.percent, 58.3); // no weights: marks-weighted 70/120
  const w = finalCourseGrade(entries, { CAT: 30, FINAL_EXAM: 70 })!;
  assert.equal(w.percent, 65); // 100*0.3 + 50*0.7
  assert.equal(w.letter, "B");
  assert.equal(w.weighted, true);
});
test("final grade: assignments count once released, a missed past-due one is zero, an unreleased or unmarked one is left out", () => {
  const done = asg("ASSIGNMENT", 50, "2026-10-01T00:00:00Z", [["s1", 40]]);
  const missed = asg("ASSIGNMENT", 50, "2026-10-02T00:00:00Z", []);
  const notDue = asg("ASSIGNMENT", 50, "2026-12-01T00:00:00Z", []);
  const held = asg("ASSIGNMENT", 50, "2026-10-01T00:00:00Z", [["s1", 50]], { released: false });
  const unmarked = asg("ASSIGNMENT", 50, "2026-10-01T00:00:00Z", [["s1", null]]);
  const comp = asg("ASSIGNMENT", 50, "2026-10-01T00:00:00Z", [], { competencyBased: true });
  const e = entriesForStudent("s1", [], [done, missed, notDue, held, unmarked, comp], NOW);
  assert.equal(e.length, 2);
  assert.equal(finalCourseGrade(e, {})!.percent, 40); // 40 / 100
});
test("final grade: marks cannot exceed the total, and nothing countable gives no grade", () => {
  const over = quiz("CAT", 10, [["s1", 12, "2026-09-01T00:00:00Z"]]);
  assert.equal(finalCourseGrade(entriesForStudent("s1", [over], [], NOW), {})!.percent, 100);
  assert.equal(finalCourseGrade([], {}), null);
  const awaiting = quiz("CAT", 10, [["s1", null, "2026-09-01T00:00:00Z"]]);
  assert.equal(finalCourseGrade(entriesForStudent("s1", [awaiting], [], NOW), {}), null);
});
test("final grade: weights set for categories the student has nothing in fall back to what exists", () => {
  const cat = quiz("CAT", 20, [["s1", 10, "2026-09-01T00:00:00Z"]]);
  const g = finalCourseGrade(entriesForStudent("s1", [cat], [], NOW), { FINAL_EXAM: 100 })!;
  assert.equal(g.percent, 50);
  assert.equal(g.weighted, false);
});

// ---- GRD009 configurable grading scale
import { percentToLetterGrade, GRADE_BANDS } from "../src/lib/grade-scale.ts";
import { weightedCourseGrade } from "../src/lib/gradebook-engine.ts";

test("letter scale: built-in scale is unchanged when no bands are passed", () => {
  assert.equal(percentToLetterGrade(70), "A");
  assert.equal(percentToLetterGrade(69.9), "B");
  assert.equal(percentToLetterGrade(39.9), "E");
  assert.equal(percentToLetterGrade(250), "A");
  assert.equal(percentToLetterGrade(-5), "E");
});
test("letter scale: a configured scale (any order) decides the letter", () => {
  const bands = [
    { min: 0, letter: "F" },
    { min: 80, letter: "HD" },
    { min: 65, letter: "D" },
    { min: 50, letter: "P" },
  ];
  assert.equal(percentToLetterGrade(82, bands), "HD");
  assert.equal(percentToLetterGrade(65, bands), "D");
  assert.equal(percentToLetterGrade(49.99, bands), "F");
});
test("letter scale: the gradebook and the final grade both use the configured bands", () => {
  const bands = [
    { min: 0, letter: "F" },
    { min: 50, letter: "P" },
    { min: 75, letter: "D" },
  ];
  assert.equal(weightedCourseGrade([{ category: "CAT", percent: 80 }], {}, bands).letter, "D");
  assert.equal(
    weightedCourseGrade([{ category: "CAT", percent: 80 }], { CAT: 100 }, bands).letter,
    "D",
  );
  const entries = entriesForStudent(
    "s1",
    [quiz("CAT", 100, [["s1", 60, "2026-09-01T00:00:00Z"]])],
    [],
    NOW,
  );
  assert.equal(finalCourseGrade(entries, {}, bands)!.letter, "P");
  assert.equal(finalCourseGrade(entries, {})!.letter, "B");
});

// ---- GRD015 which attempt a change request amends
import { pickAmendableAttempt } from "../src/lib/course-final-grade.ts";
test("change request: amends the attempt that decides the official grade", () => {
  const at = [
    { score: 4, submittedAt: T("2026-09-01T00:00:00Z") },
    { score: 9, submittedAt: T("2026-09-02T00:00:00Z") },
    { score: 6, submittedAt: T("2026-09-03T00:00:00Z") },
  ];
  assert.equal(pickAmendableAttempt(at, "HIGHEST")!.score, 9);
  assert.equal(pickAmendableAttempt(at, "FIRST")!.score, 4);
  assert.equal(pickAmendableAttempt(at, "LATEST")!.score, 6);
  assert.equal(pickAmendableAttempt(at, "AVERAGE")!.score, 6);
});
test("change request: unmarked attempts are ignored unless nothing is marked; none gives null", () => {
  const at = [
    { score: null, submittedAt: T("2026-09-05T00:00:00Z") },
    { score: 3, submittedAt: T("2026-09-01T00:00:00Z") },
  ];
  assert.equal(pickAmendableAttempt(at, "LATEST")!.score, 3);
  assert.equal(
    pickAmendableAttempt([{ score: null, submittedAt: T("2026-09-05T00:00:00Z") }], "HIGHEST")!
      .score,
    null,
  );
  assert.equal(pickAmendableAttempt([], "HIGHEST"), null);
});

// ---- QUIZ005/006 scheduling rules
import {
  checkAvailability,
  hasAttemptTimer,
  isFixedSitting,
  quizClosesAt,
  quizOpensAt,
} from "../src/lib/quiz-engine.ts";
const sched = (type: string, extra: Record<string, unknown> = {}) =>
  ({
    isDraft: false,
    type,
    scheduledAt: T("2026-10-20T09:00:00Z"),
    durationMinutes: 30,
    maxAttempts: 1,
    ...extra,
  }) as Parameters<typeof checkAvailability>[0];
const ctx = (now: string) => ({ now: T(now), attemptsUsed: 0 });
test("practice quiz: 'opens at' really holds it back, and does not close it after the time limit", () => {
  const a = sched("FORMATIVE_QUIZ");
  assert.equal(checkAvailability(a, ctx("2026-10-20T08:00:00Z")).code, "not_open");
  assert.equal(checkAvailability(a, ctx("2026-10-20T09:10:00Z")).open, true);
  assert.equal(checkAvailability(a, ctx("2026-10-22T09:00:00Z")).open, true); // days later, still open
  assert.equal(quizClosesAt(a), null);
  assert.equal(hasAttemptTimer(a), true); // each attempt still has its own 30 minutes
  assert.equal(isFixedSitting(a), false);
});
test("fixed sitting (CAT/exam): everyone shares one window; no per-attempt timer", () => {
  const a = sched("CAT");
  assert.equal(checkAvailability(a, ctx("2026-10-20T08:59:00Z")).code, "not_open");
  assert.equal(checkAvailability(a, ctx("2026-10-20T09:20:00Z")).open, true);
  assert.equal(checkAvailability(a, ctx("2026-10-20T09:31:00Z")).code, "closed");
  assert.equal(quizClosesAt(a)!.toISOString(), "2026-10-20T09:30:00.000Z");
  assert.equal(hasAttemptTimer(a), false);
});
test("explicit open/close dates win over the sitting rule; no schedule means always open", () => {
  const a = sched("CAT", {
    opensAt: T("2026-10-19T00:00:00Z"),
    closesAt: T("2026-10-25T00:00:00Z"),
  });
  assert.equal(quizOpensAt(a)!.toISOString(), "2026-10-19T00:00:00.000Z");
  assert.equal(checkAvailability(a, ctx("2026-10-24T00:00:00Z")).open, true);
  const none = {
    isDraft: false,
    type: "CAT",
    scheduledAt: null,
    durationMinutes: 20,
    maxAttempts: 1,
  } as Parameters<typeof checkAvailability>[0];
  assert.equal(checkAvailability(none, ctx("2030-01-01T00:00:00Z")).open, true);
  assert.equal(hasAttemptTimer(none), true);
});

// ---- QUIZ014/015 random selection by topic and difficulty
import { drawRandom, randomShortfalls } from "../src/lib/quiz-engine.ts";
const pool = [
  { id: "t1", topic: "Tax", difficulty: "easy" },
  { id: "t2", topic: "Tax", difficulty: "hard" },
  { id: "t3", topic: "tax ", difficulty: "hard" },
  { id: "v1", topic: "VAT", difficulty: "easy" },
  { id: "v2", topic: "VAT", difficulty: "hard" },
  { id: "n1", topic: null, difficulty: "easy" },
];
test("random draw: topic and difficulty match regardless of case and spacing", () => {
  const got = drawRandom(pool, [{ count: 3, topic: "TAX" }], "seed");
  assert.deepEqual(got.map((q) => q.id).sort(), ["t1", "t2", "t3"]);
  assert.equal(drawRandom(pool, [{ count: 5, difficulty: "Hard" }], "seed").length, 3);
});
test("random draw: stable per seed, no question twice, different students can differ", () => {
  const rules = [
    { count: 2, topic: "Tax" },
    { count: 2, topic: "VAT" },
  ];
  const a = drawRandom(pool, rules, "alice"),
    b = drawRandom(pool, rules, "alice");
  assert.deepEqual(
    a.map((q) => q.id),
    b.map((q) => q.id),
  );
  assert.equal(new Set(a.map((q) => q.id)).size, 4);
});
test("random draw: overlapping rules still fill when the bank allows it", () => {
  // rule 1 (any 2 hard) could take t2+t3 and starve rule 2 (2 Tax); the draw takes v2 first and keeps a Tax question back.
  const rules = [
    { count: 2, difficulty: "hard" },
    { count: 2, topic: "Tax" },
  ];
  for (const seed of ["a", "b", "c", "d", "e", "f", "g", "h"]) {
    const got = drawRandom(pool, rules, seed);
    assert.equal(got.length, 4, `seed ${seed}`);
    assert.equal(new Set(got.map((q) => q.id)).size, 4);
  }
  assert.deepEqual(randomShortfalls(pool, rules), []);
  // genuinely impossible: 3 hard needed overall by rule 1 + all 3 Tax by rule 2 (only 3 hard exist, 2 of them Tax)
  assert.equal(
    randomShortfalls(pool, [
      { count: 2, difficulty: "hard" },
      { count: 3, topic: "Tax" },
    ]).length,
    1,
  );
});
test("random draw: publish check reports what each rule is short by, counting overlap", () => {
  assert.deepEqual(randomShortfalls(pool, [{ count: 4, topic: "VAT" }]), [
    { rule: 0, wanted: 4, available: 2 },
  ]);
  assert.deepEqual(
    randomShortfalls(pool, [
      { count: 3, topic: "Tax" },
      { count: 2, topic: "Tax" },
    ]),
    [{ rule: 1, wanted: 2, available: 0 }],
  );
  assert.deepEqual(randomShortfalls(pool, [{ count: 2, topic: "VAT" }]), []);
});
