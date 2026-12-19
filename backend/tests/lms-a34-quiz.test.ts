import test from "node:test";
import assert from "node:assert/strict";
import * as Q from "../src/lib/a34-quiz-rules.ts";
import {
  scoreQuestion,
  normaliseQuestion,
  studentView,
  parseRandomRules,
  drawRandom,
  isAutoMarkable,
  describeCorrect,
} from "../src/lib/quiz-engine.ts";

test("QUIZ032: formula evaluator is safe and correct", () => {
  assert.equal(Q.evalFormula("2 + 3 * 4"), 14);
  assert.equal(Q.evalFormula("(2 + 3) * 4"), 20);
  assert.equal(Q.evalFormula("2 ^ 3 ^ 2"), 512);
  assert.equal(Q.evalFormula("-x ^ 2", { x: 3 }), -9);
  assert.equal(Q.evalFormula("sqrt(a*a + b*b)", { a: 3, b: 4 }), 5);
  assert.equal(Q.evalFormula("max(1, 5, 3) + min(2, 9)"), 7);
  assert.ok(Math.abs(Q.evalFormula("pi * r ^ 2", { r: 2 }) - 12.566370614) < 1e-6);
  for (const bad of [
    "process.exit(1)",
    "constructor",
    "1/0",
    "a +",
    "((1)",
    "foo(2)",
    "2 $ 3",
    "1 ++ 2 )",
    "x",
  ])
    assert.throws(() => Q.evalFormula(bad), `should reject ${bad}`);
  assert.throws(() => Q.evalFormula("1".repeat(300)));
  assert.throws(() => Q.evalFormula("(".repeat(50) + "1" + ")".repeat(50)));
});
test("QUIZ032: variables are stable per learner, differ between learners, and respect step and range", () => {
  const vars = { a: { min: 1, max: 10, step: 1 }, b: { min: 0.5, max: 2, step: 0.5 } };
  const one = Q.drawFormulaVars(vars, "q1:u1"),
    again = Q.drawFormulaVars(vars, "q1:u1");
  assert.deepEqual(one, again);
  const seen = new Set<string>();
  for (let i = 0; i < 40; i++) {
    const v = Q.drawFormulaVars(vars, `q1:u${i}`);
    seen.add(JSON.stringify(v));
    assert.ok(v.a >= 1 && v.a <= 10 && Number.isInteger(v.a));
    assert.ok([0.5, 1, 1.5, 2].includes(v.b));
  }
  assert.ok(seen.size > 5, "different learners get different numbers");
});
test("QUIZ032: validation catches the mistakes authors make", () => {
  const ok = {
    expr: "a * b",
    vars: { a: { min: 1, max: 5, step: 1 }, b: { min: 1, max: 5, step: 1 } },
    tolerance: 0.1,
  };
  assert.equal(Q.validateFormulaConfig(ok, "What is {a} times {b}?"), null);
  assert.match(Q.validateFormulaConfig(ok, "What is {a} times 3?")!, /not used/);
  assert.match(Q.validateFormulaConfig(ok, "What is {a} times {b} and {c}?")!, /no such variable/);
  assert.match(
    Q.validateFormulaConfig({ ...ok, expr: "a / (b - b)" }, "{a} {b}")!,
    /fails for some values/,
  );
  assert.match(
    Q.validateFormulaConfig(
      { ...ok, vars: { a: { min: 5, max: 1, step: 1 }, b: ok.vars.b } },
      "{a} {b}",
    )!,
    /below its minimum/,
  );
  assert.match(
    Q.validateFormulaConfig(
      { ...ok, vars: { pi: { min: 1, max: 2, step: 1 }, b: ok.vars.b } },
      "{pi} {b}",
    )!,
    /can't be used/,
  );
  assert.match(Q.validateFormulaConfig({ ...ok, expr: "" }, "{a}{b}")!, /Write the formula/);
});
test("QUIZ032: a formula question resolves to a numeric key and is scored with tolerance", () => {
  const cfg = {
    expr: "a * b",
    vars: { a: { min: 2, max: 9, step: 1 }, b: { min: 2, max: 9, step: 1 } },
    tolerance: 1,
    toleranceType: "percent" as const,
  };
  const r = Q.instantiateFormula(cfg, "Multiply {a} by {b}.", "q:u");
  assert.match(r.prompt, /Multiply \d by \d\./);
  assert.equal(r.answer, r.vars.a * r.vars.b);
  const q = { id: "q", type: "formula", marks: 4, config: { formula: cfg, numeric: r.numeric } };
  assert.equal(isAutoMarkable(q), true);
  assert.equal(scoreQuestion(q, String(r.answer)).marksAwarded, 4);
  assert.equal(scoreQuestion(q, String(r.answer + 50)).marksAwarded, 0);
  assert.equal(
    isAutoMarkable({ id: "q", type: "formula", marks: 1, config: { formula: cfg } }),
    false,
    "unresolved formula is not auto-markable",
  );
  assert.match(describeCorrect(q) ?? "", new RegExp(String(r.answer)));
});
test("QUIZ025: drag-and-drop validation, partial credit per item, and the student view hides the key", () => {
  const cfg = {
    items: ["Cat", "Oak", "Rose", "Dog"],
    targets: ["Animal", "Plant"],
    pairs: [
      { item: "Cat", target: "Animal" },
      { item: "Oak", target: "Plant" },
      { item: "Rose", target: "Plant" },
      { item: "Dog", target: "Animal" },
    ],
  };
  assert.equal(Q.validateDragDrop(cfg), null);
  assert.match(Q.validateDragDrop({ ...cfg, items: ["Cat", "cat", "Rose", "Dog"] })!, /different/);
  assert.match(
    Q.validateDragDrop({ ...cfg, pairs: cfg.pairs.slice(1) })!,
    /exactly one correct target/,
  );
  assert.match(
    Q.validateDragDrop({
      ...cfg,
      pairs: [...cfg.pairs.slice(0, 3), { item: "Dog", target: "Mineral" }],
    })!,
    /not one of the targets/,
  );
  assert.match(
    Q.validateDragDrop({ ...cfg, targets: ["Animal", "Plant", "Mineral"] })!,
    /at least one item/,
  );
  const q = normaliseQuestion({ type: "dragdrop", prompt: "Sort", config: { dragdrop: cfg } });
  assert.ok(typeof q !== "string");
  if (typeof q === "string") return;
  const eq = { id: "d", type: "dragdrop", marks: 8, config: q.config };
  assert.equal(
    scoreQuestion(eq, JSON.stringify({ Cat: "Animal", Oak: "Plant", Rose: "Plant", Dog: "Animal" }))
      .marksAwarded,
    8,
  );
  assert.equal(
    scoreQuestion(eq, JSON.stringify({ cat: "animal", Oak: "Plant", Rose: "Animal" })).marksAwarded,
    4,
    "case-insensitive; wrong and unplaced items earn nothing",
  );
  assert.equal(
    scoreQuestion(
      { ...eq, config: { dragdrop: { ...cfg, partialCredit: false } } },
      JSON.stringify({ Cat: "Animal" }),
    ).marksAwarded,
    0,
  );
  assert.equal(scoreQuestion(eq, "not json").marksAwarded, 0);
  const v = studentView({ ...eq, prompt: "Sort" }, "u1") as unknown as {
    options: string[];
    targets: string[];
    config?: unknown;
  };
  assert.deepEqual([...v.options].sort(), ["Cat", "Dog", "Oak", "Rose"]);
  assert.deepEqual(v.targets, ["Animal", "Plant"]);
  assert.equal(JSON.stringify(v).includes("pairs"), false);
});
test("QUIZ029: code questions stay hand-marked; rubric checks give a suggestion that says tests did not run", () => {
  assert.equal(
    Q.validateCodeConfig({ language: "python", tests: [], staticChecks: [] }),
    "Add at least one test case or one rubric check so the answer can be marked.",
  );
  assert.match(
    Q.validateCodeConfig({ language: "cobol", tests: [{ input: "1", expected: "1" }] })!,
    /Choose a language/,
  );
  assert.match(
    Q.validateCodeConfig({
      language: "python",
      staticChecks: [{ pattern: "(", description: "x" }],
    })!,
    /not a valid regular expression/,
  );
  const cfg = {
    language: "python",
    tests: [{ input: "2", expected: "4" }],
    staticChecks: [
      { pattern: "def\\s+square", description: "defines square()", weight: 2 },
      { pattern: "\\*\\*|\\*", description: "multiplies" },
      { pattern: "eval\\(", description: "no eval", mustNotMatch: true },
    ],
  };
  assert.equal(Q.validateCodeConfig(cfg), null);
  const good = Q.codeSuggestion(cfg, "def square(x):\n    return x * x", 10, null);
  assert.equal(good.suggestedMarks, 10);
  assert.equal(good.testsRun, false);
  assert.match(good.note, /NOT run/);
  const partial = Q.codeSuggestion(cfg, "def square(x):\n    return eval('x')", 10, null);
  assert.equal(partial.checks.filter((c) => c.passed).length, 1);
  assert.ok(partial.suggestedMarks < 10);
  const withRunner = Q.codeSuggestion(cfg, "def square(x):\n    return x * x", 10, [
    { passed: false },
  ]);
  assert.equal(withRunner.suggestedMarks, 5, "static 100% and tests 0% average to half");
  assert.equal(isAutoMarkable({ type: "code", correctAnswer: null, config: { code: cfg } }), false);
  assert.equal(
    scoreQuestion({ id: "c", type: "code", marks: 5, config: { code: cfg } }, "x").needsManual,
    true,
  );
});
test("QUIZ013: pool validation and draw rules that name a pool", () => {
  const bank = new Set(["a", "b", "c", "d"]);
  assert.equal(Q.validatePool("Week 1", ["a", "b"], bank), null);
  assert.match(Q.validatePool("", ["a"], bank)!, /name/);
  assert.match(Q.validatePool("P", [], bank)!, /at least one/);
  assert.match(Q.validatePool("P", ["a", "a"], bank)!, /twice/);
  assert.match(Q.validatePool("P", ["a", "zzz"], bank)!, /not in this unit/);
  const rules = parseRandomRules([
    { count: 2, poolId: "p1" },
    { count: 1, topic: "t" },
  ]);
  assert.equal(rules[0].poolId, "p1");
  const cands = [
    { id: "a", poolIds: ["p1"] },
    { id: "b", poolIds: ["p1"] },
    { id: "c", poolIds: [] },
    { id: "d", poolIds: ["p2"] },
  ];
  const drawn = drawRandom(cands, [{ count: 2, poolId: "p1" }], "seed");
  assert.deepEqual(drawn.map((d) => d.id).sort(), ["a", "b"], "only pool members are drawn");
  assert.equal(drawRandom(cands, [{ count: 5, poolId: "p2" }], "s").length, 1);
  const short = Q.poolShortfalls(
    [
      { count: 3, poolId: "p1" },
      { count: 1, poolId: "gone" },
    ],
    new Map([["p1", new Set(["a", "b"])]]),
    cands,
  );
  assert.deepEqual(
    short.map((s) => [s.rule, s.available]),
    [
      [0, 2],
      [1, 0],
    ],
  );
});
test("QUIZ004: template settings are validated and become assessment data", () => {
  const ok = Q.validateTemplateSettings({
    durationMinutes: 30,
    maxAttempts: 2,
    shuffleQuestions: true,
    gradingMethod: "AVERAGE",
    resultVisibility: "AFTER_CLOSE",
    instructions: " Read carefully ",
  });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.clean.instructions, "Read carefully");
  const bad = Q.validateTemplateSettings({
    durationMinutes: 0,
    gradingMethod: "BEST",
    shuffleQuestions: "yes",
    isDraft: false,
  });
  assert.equal(bad.errors.length, 4);
  const bp = Q.validateBlueprint([
    { count: 5, difficulty: "easy" },
    { count: 2, topic: " Tax ", poolId: "p" },
  ]);
  assert.deepEqual(bp.errors, []);
  assert.equal(bp.clean[1].topic, "Tax");
  assert.match(Q.validateBlueprint([{ count: 0 }]).errors[0], /count/);
  assert.match(Q.validateBlueprint([{ count: 1, difficulty: "x" }]).errors[0], /difficulty/);
  const data = Q.assessmentDataFromTemplate(ok.clean, bp.clean);
  assert.equal(data.totalMarks, 100);
  assert.equal((data.randomRules as unknown[]).length, 2);
  assert.equal(data.gradingMethod, "AVERAGE");
});
test("QUIZ010: diagnostic groups by outcome, no pass/fail, weak below the threshold", () => {
  const d = Q.diagnosticByOutcome(
    [
      { questionId: "1", key: "LO1", label: "Add", maxMarks: 2, marksAwarded: 2 },
      { questionId: "2", key: "LO1", label: "Add", maxMarks: 2, marksAwarded: 2 },
      { questionId: "3", key: "LO2", label: "Divide", maxMarks: 2, marksAwarded: 0 },
      { questionId: "4", key: "LO2", label: "Divide", maxMarks: 2, marksAwarded: 1 },
      { questionId: "5", key: null, maxMarks: 1, marksAwarded: null },
    ],
    60,
  );
  assert.deepEqual(d.weak, ["unclassified", "LO2"]); // weakest first
  assert.deepEqual(
    d.outcomes.map((o) => [o.key, o.percent, o.weak]),
    [
      ["unclassified", 0, true],
      ["LO2", 25, true],
      ["LO1", 100, false],
    ],
  );
  assert.deepEqual(d.strong, ["LO1"]);
  assert.match(Q.validateWeakThreshold(0)!, /1 to 99/);
  assert.equal(Q.validateWeakThreshold(60), null);
});
test("QUIZ038/044: review policy decides score, answers and feedback by time", () => {
  const now = new Date("2026-11-10T10:00:00Z"),
    later = new Date("2026-11-12T10:00:00Z"),
    closes = new Date("2026-11-11T10:00:00Z");
  assert.deepEqual(Q.feedbackVisible(null, now, { closesAt: null }), {
    score: true,
    answers: true,
    feedback: true,
    reason: null,
  });
  const never = Q.feedbackVisible(
    { showAnswers: "never", showScore: true, showFeedback: true, releaseAt: null },
    now,
    { closesAt: null },
  );
  assert.equal(never.answers, false);
  assert.equal(never.score, true);
  assert.match(never.reason!, /not shown/);
  const afterClose = {
    showAnswers: "after_close" as const,
    showScore: true,
    showFeedback: true,
    releaseAt: null,
  };
  assert.equal(Q.feedbackVisible(afterClose, now, { closesAt: closes }).answers, false);
  assert.equal(Q.feedbackVisible(afterClose, later, { closesAt: closes }).answers, true);
  const timed = {
    showAnswers: "after_attempt" as const,
    showScore: true,
    showFeedback: true,
    releaseAt: later,
  };
  const early = Q.feedbackVisible(timed, now, { closesAt: null });
  assert.equal(early.answers, false);
  assert.equal(early.feedback, false);
  assert.equal(early.score, true);
  assert.match(early.reason!, /released on/);
  assert.equal(Q.feedbackVisible(timed, later, { closesAt: null }).answers, true);
  const noFb = Q.feedbackVisible(
    { showAnswers: "after_attempt", showScore: true, showFeedback: false, releaseAt: null },
    now,
    { closesAt: null },
  );
  assert.equal(noFb.answers, true);
  assert.equal(noFb.feedback, false);
  const hiddenScore = Q.feedbackVisible(
    { showAnswers: "after_attempt", showScore: false, showFeedback: true, releaseAt: null },
    now,
    { closesAt: null },
  );
  assert.equal(hiddenScore.answers, false, "no answers while the score is hidden");
  assert.match(Q.validateReviewPolicy({ showAnswers: "sometimes" }, null)!, /one of/);
  assert.match(
    Q.validateReviewPolicy({ showAnswers: "after_close", releaseAt: now }, closes)!,
    /before the quiz closes/,
  );
  assert.match(
    Q.validateReviewPolicy({ showAnswers: "after_attempt", showScore: false }, null)!,
    /score is hidden/,
  );
  const items = [
    {
      explanation: "why",
      answerFeedback: "x",
      incorrectExplanation: "y",
      markerFeedback: "z",
      other: 1,
    },
  ];
  assert.equal(Q.redactReview(items, noFb)![0].explanation, null);
  assert.equal(Q.redactReview(items, noFb)![0].other, 1);
  assert.equal(Q.redactReview(items, early), null);
  assert.equal(
    Q.redactReview(items, { score: true, answers: true, feedback: true, reason: null }),
    items,
  );
  assert.equal(Q.redactReview(null, early), null);
});
test("QUIZ046: boundaries must be contiguous 0–100 with no overlap; band lookup is half-open except the top", () => {
  const good = [
    { label: "Fail", min: 0, max: 40 },
    { label: "Pass", min: 40, max: 60 },
    { label: "Credit", min: 60, max: 75 },
    { label: "Distinction", min: 75, max: 100 },
  ];
  const v = Q.validateBands(good.slice().reverse());
  assert.deepEqual(v.errors, []);
  assert.equal(v.bands[0].label, "Fail");
  assert.match(
    Q.validateBands([
      { label: "A", min: 5, max: 50 },
      { label: "B", min: 50, max: 100 },
    ]).errors[0],
    /start at 0/,
  );
  assert.match(
    Q.validateBands([
      { label: "A", min: 0, max: 50 },
      { label: "B", min: 50, max: 90 },
    ]).errors[0],
    /end at 100/,
  );
  assert.match(
    Q.validateBands([
      { label: "A", min: 0, max: 55 },
      { label: "B", min: 50, max: 100 },
    ]).errors[0],
    /overlap/,
  );
  assert.match(
    Q.validateBands([
      { label: "A", min: 0, max: 45 },
      { label: "B", min: 50, max: 100 },
    ]).errors[0],
    /gap/,
  );
  assert.match(
    Q.validateBands([
      { label: "A", min: 0, max: 50 },
      { label: "a", min: 50, max: 100 },
    ]).errors.join(" "),
    /different/,
  );
  assert.match(Q.validateBands([{ label: "A", min: 0, max: 100 }]).errors[0], /at least two/);
  assert.match(
    Q.validateBands([
      { label: "A", min: 60, max: 40 },
      { label: "B", min: 0, max: 100 },
    ]).errors[0],
    /0 ≤ from < to ≤ 100/,
  );
  const at = (p: number) => Q.bandFor(p, good)?.label;
  assert.deepEqual(
    [at(0), at(39.9), at(40), at(59.99), at(60), at(74.9), at(75), at(100), at(120), at(-5)],
    [
      "Fail",
      "Fail",
      "Pass",
      "Pass",
      "Credit",
      "Credit",
      "Distinction",
      "Distinction",
      "Distinction",
      "Fail",
    ],
  );
  assert.equal(Q.bandFor(NaN, good), null);
  assert.equal(Q.bandFor(50, []), null);
});
test("QUIZ049: timings are clamped, analysed per question and outliers flagged", () => {
  assert.deepEqual(
    Q.cleanTimings({ a: 30, b: -5, c: 99999, d: NaN, zz: 10 }, new Set(["a", "b", "c", "d"])),
    { a: 30, c: 3600 },
  );
  assert.equal(Q.median([5, 1, 3]), 3);
  assert.equal(Q.median([1, 2, 3, 4]), 2.5);
  assert.equal(Q.median([]), 0);
  const rows = [
    ...[20, 22, 25, 24, 21, 23, 26, 400].map((s, i) => ({
      questionId: "q1",
      studentUserId: `u${i}`,
      seconds: s,
    })),
    ...[300, 320, 280, 310, 305].map((s, i) => ({
      questionId: "q2",
      studentUserId: `u${i}`,
      seconds: s,
    })),
    { questionId: "q3", studentUserId: "u1", seconds: 4 },
  ];
  const a = Object.fromEntries(Q.timingAnalysis(rows).map((x) => [x.questionId, x]));
  assert.equal(a.q1.longOutliers, 1);
  assert.equal(a.q1.verdict, "typical");
  assert.equal(a.q2.verdict, "slow_question");
  assert.equal(a.q3.verdict, "too_few_to_judge");
  assert.equal(Q.timingAnalysis(rows)[0].questionId, "q2", "slowest first");
});
test("QUIZ050: misconceptions are tagged on distractors only and tallied from wrong picks", () => {
  assert.equal(
    Q.validateMisconceptions({ B: "Adds instead of multiplies" }, ["A", "B", "C"]),
    null,
  );
  assert.match(Q.validateMisconceptions({ Z: "x" }, ["A", "B"])!, /not one of/);
  assert.match(Q.validateMisconceptions({ A: "" }, ["A"])!, /short description/);
  assert.match(Q.validateMisconceptions([] as never, ["A"])!, /map/);
  const qs = [
    {
      id: "q1",
      type: "mcq",
      correct: ["A"],
      misconceptions: { B: "Adds instead of multiplies", C: "Forgets units" },
    },
    {
      id: "q2",
      type: "mcq_multi",
      correct: ["X", "Y"],
      misconceptions: { Z: "Adds instead of multiplies" },
    },
  ];
  const t = Q.misconceptionTally(qs, [
    { questionId: "q1", answer: "B" },
    { questionId: "q1", answer: "b " },
    { questionId: "q1", answer: "A" },
    { questionId: "q1", answer: "C" },
    { questionId: "q2", answer: JSON.stringify(["X", "Z"]) },
    { questionId: "q2", answer: JSON.stringify(["Q"]) },
    { questionId: "nope", answer: "B" },
  ]);
  assert.equal(t.misconceptions[0].misconception, "Adds instead of multiplies");
  assert.equal(t.misconceptions[0].count, 3);
  assert.equal(t.wrongPicks, 5);
  assert.equal(t.taggedPicks, 4);
  assert.equal(t.untaggedPicks, 1);
  assert.equal(t.misconceptions[0].share, 60);
  const norm = normaliseQuestion({
    type: "mcq",
    prompt: "Q?",
    options: ["A", "B", "C"],
    correctAnswer: "A",
    config: { misconceptions: { B: "Adds" } },
  });
  assert.ok(typeof norm !== "string" && norm.config?.misconceptions?.B === "Adds");
  assert.equal(
    typeof normaliseQuestion({
      type: "mcq",
      prompt: "Q?",
      options: ["A", "B"],
      correctAnswer: "A",
      config: { misconceptions: { Z: "x" } },
    }),
    "string",
  );
});
test("QUIZ054: accessibility options merge with approved extra time", () => {
  const m = Q.mergeAccessibility(
    { largeText: true, reader: true },
    { extraTimeMinutes: 15, status: "approved", notes: "dyslexia support" },
    60,
  );
  assert.equal(m.effectiveDurationMinutes, 75);
  assert.equal(m.largeText, true);
  assert.equal(m.reducedMotion, false);
  assert.equal(m.questionsPerPageHint, 1);
  assert.equal(m.accommodationNote, "dyslexia support");
  const revoked = Q.mergeAccessibility(null, { extraTimeMinutes: 15, status: "revoked" }, 60);
  assert.equal(revoked.effectiveDurationMinutes, 60);
  assert.equal(revoked.accommodationNote, null);
  assert.equal(Q.mergeAccessibility(null, null, null).effectiveDurationMinutes, null);
  assert.deepEqual(Q.validatePrefs({ reader: true, largeText: false }).errors, []);
  assert.equal(Q.validatePrefs({ bogus: true }).errors.length, 1);
  assert.equal(Q.validatePrefs({ reader: "yes" }).errors.length, 1);
});
test("QUIZ057: a long silence is a drop, grace is capped per drop and in total, and auto-submit waits inside the window", () => {
  const t0 = new Date("2026-11-10T10:00:00Z");
  const at = (s: number) => new Date(t0.getTime() + s * 1000);
  assert.deepEqual(Q.classifyBeat(null, at(0)), { dropped: false, gapSeconds: 0, graceSeconds: 0 });
  assert.equal(Q.classifyBeat(t0, at(20)).dropped, false);
  assert.equal(Q.classifyBeat(t0, at(60)).dropped, false);
  const d = Q.classifyBeat(t0, at(100));
  assert.deepEqual([d.dropped, d.gapSeconds, d.graceSeconds], [true, 100, 100]);
  assert.equal(Q.classifyBeat(t0, at(900)).graceSeconds, 180, "per-drop cap");
  assert.equal(
    Q.classifyBeat(t0, at(900), Q.DEFAULT_CONN_POLICY, 500).graceSeconds,
    100,
    "total cap leaves 100 of 600",
  );
  assert.equal(Q.classifyBeat(t0, at(900), Q.DEFAULT_CONN_POLICY, 600).graceSeconds, 0);
  const ev = [
    { kind: "heartbeat", at: t0 },
    { kind: "restored", at: at(300), meta: { gapSeconds: 280, graceSeconds: 180 } },
    { kind: "restored", at: at(700), meta: { gapSeconds: 90, graceSeconds: 90 } },
  ];
  const s = Q.connectionSummary(ev);
  assert.deepEqual([s.drops, s.totalGapSeconds, s.graceSeconds], [2, 370, 270]);
  assert.equal(s.lastBeatAt?.getTime(), at(700).getTime());
  assert.equal(Q.insideGrace(ev, at(720)), false, "just beat, connected");
  assert.equal(
    Q.insideGrace(ev, at(700 + 100)),
    true,
    "silent past the drop threshold but within grace",
  );
  assert.equal(Q.insideGrace(ev, at(700 + 60 + 400)), false, "grace used up");
  assert.equal(Q.insideGrace([], at(5)), false);
});
