import test from "node:test";
import assert from "node:assert/strict";
import * as s from "../src/lib/a42-skl-rules.ts";

test("SKL001 interactive kinds grade and strip answer keys", () => {
  const mc = {
    questions: [
      { prompt: "2+2", options: ["3", "4"], answer: 1, explain: "Add." },
      { prompt: "primes", options: ["2", "4", "5"], answer: [0, 2] },
    ],
  };
  assert.equal(s.configProblem("multiple_choice", mc), null);
  assert.equal(s.grade("multiple_choice", mc, { "0": 1, "1": [0, 2] }).pct, 100);
  const part = s.grade("multiple_choice", mc, { "0": 0, "1": [0, 1] });
  assert.equal(part.score, 0);
  assert.match(part.feedback[0].message, /Add\./);
  const pub = s.publicConfig("multiple_choice", mc);
  assert.equal(pub.questions[0].answer, undefined);
  assert.equal(pub.questions[1].multi, true);
  assert.equal(
    s.grade("ordering", { items: ["a", "b", "c"] }, { order: ["a", "c", "b"] }).score,
    1,
  );
  assert.equal(
    s.grade(
      "matching",
      {
        pairs: [
          { left: "x", right: "1" },
          { left: "y", right: "2" },
        ],
      },
      { x: "1", y: "1" },
    ).score,
    1,
  );
  assert.equal(
    s.grade(
      "fill_blank",
      { blanks: [{ id: "b1", accept: ["VAT", "value added tax"] }] },
      { b1: " vat " },
    ).pct,
    100,
  );
  assert.equal(
    s
      .configProblem("multiple_choice", { questions: [{ prompt: "x", options: ["a"], answer: 0 }] })
      ?.startsWith("Each question"),
    true,
  );
});
test("SKL005 referencing exercise rewards the right pattern and explains misses", () => {
  const cfg = {
    style: "apa",
    source: {
      kind: "book",
      authors: ["Jane Smith"],
      year: 2020,
      title: "Learning to learn",
      publisher: "Pearson",
    },
  };
  assert.equal(s.configProblem("referencing", cfg), null);
  const want = "Smith, J. (2020). Learning to learn. Pearson.";
  const ok = s.grade("referencing", cfg, { reference: want });
  const bad = s.grade("referencing", cfg, { reference: "Smith 2020 Learning to learn Pearson" });
  assert.ok(bad.pct < 100);
  assert.ok(bad.pct > 40);
  assert.ok(bad.feedback.find((f) => f.id === "format" && !f.ok));
  assert.ok(ok.pct >= bad.pct);
});
test("SKL004 source evaluation (CRAAP)", () => {
  const cfg = {
    sources: [
      {
        id: "s1",
        text: "Blog, undated",
        expected: { currency: "fail", authority: "fail" },
        reliable: false,
      },
    ],
  };
  assert.equal(
    s.grade("source_evaluation", cfg, {
      s1: { currency: "fail", authority: "fail", reliable: false },
    }).pct,
    100,
  );
  const w = s.grade("source_evaluation", cfg, {
    s1: { currency: "pass", authority: "fail", reliable: true },
  });
  assert.equal(w.score, 1);
});
test("SKL006 spreadsheet evaluator: arithmetic, functions, ranges, cycles, errors", () => {
  const g = s.evalGrid({
    A1: 10,
    A2: 20,
    A3: "=SUM(A1:A2)",
    B1: "=A3*2+1",
    B2: "=AVERAGE(A1:A3)",
    B3: "=IF(A1>5,100,0)",
    C1: "=ROUND(10/3,2)",
    D1: "=D2",
    D2: "=D1",
    E1: "=1/0",
    F1: "=2^3^1",
    G1: "=-A1+(3-1)*2",
    H1: "=MAX(A1:A3)-MIN(A1:A3)",
  });
  assert.equal(g.A3, 30);
  assert.equal(g.B1, 61);
  assert.equal(g.B2, 20);
  assert.equal(g.B3, 100);
  assert.equal(g.C1, 3.33);
  assert.equal(g.D1, "#CYCLE");
  assert.equal(g.E1, "#ERR");
  assert.equal(g.F1, 8);
  assert.equal(g.G1, -6);
  assert.equal(g.H1, 20);
  const cfg = {
    given: { A1: 10, A2: 20 },
    editable: ["A3"],
    tasks: [{ cell: "A3", expected: 30, requireFormula: true }],
  };
  assert.equal(s.grade("spreadsheet", cfg, { cells: { A3: "=A1+A2" } }).pct, 100);
  assert.equal(s.grade("spreadsheet", cfg, { cells: { A3: 30 } }).pct, 50);
  assert.equal(s.grade("spreadsheet", cfg, { cells: { A3: "=A1+A2", A1: 999 } }).pct, 100);
});
test("SKL007 word processing from markdown-like text and from a model", () => {
  const cfg = {
    requirements: {
      minHeadings: 2,
      headingOrder: true,
      requireList: true,
      minWords: 10,
      minCitations: 1,
      imagesNeedAlt: true,
    },
  };
  const text =
    "# Title\n\nSome intro words here as the first paragraph (Smith, 2020).\n\n## Part\n\n- one\n- two\n\n![chart](x.png)";
  assert.equal(s.grade("word_processing", cfg, { text }).pct, 100);
  const g = s.grade("word_processing", cfg, { text: "# A\n\n### B\n\nshort" });
  assert.ok(g.feedback.find((f) => f.id === "heading-order" && !f.ok));
  assert.ok(g.feedback.find((f) => f.id === "list" && !f.ok));
});
test("SKL008 presentation rules", () => {
  const cfg = {
    requirements: {
      minSlides: 3,
      maxSlides: 5,
      titleSlide: true,
      everySlideTitled: true,
      maxBulletsPerSlide: 4,
      requireNotes: true,
      imagesNeedAlt: true,
    },
  };
  const ok = [
    { title: "Intro", notes: "n" },
    { title: "Body", bullets: ["a", "b"], notes: "n", images: [{ alt: "x" }] },
    { title: "Done", notes: "n" },
  ];
  assert.equal(s.grade("presentation", cfg, { slides: ok }).pct, 100);
  const bad = s.grade("presentation", cfg, {
    slides: [{ title: "Intro" }, { bullets: ["1", "2", "3", "4", "5"] }],
  });
  assert.ok(bad.pct < 50);
});
test("SKL009 accounting journal and trial balance", () => {
  assert.equal(
    s.entryProblem({
      lines: [
        { account: "Cash", debit: 100 },
        { account: "Sales", credit: 90 },
      ],
    }),
    "Debits (100) do not equal credits (90).",
  );
  assert.equal(
    s
      .entryProblem({
        lines: [
          { account: "Cash", debit: 5, credit: 5 },
          { account: "x", credit: 0 },
        ],
      })
      ?.includes("both"),
    true,
  );
  const cfg = {
    mode: "journal",
    expectedBalances: [
      { account: "Cash", balance: 70 },
      { account: "Sales", balance: -100 },
    ],
  };
  const entries = [
    {
      lines: [
        { account: "Cash", debit: 100 },
        { account: "Sales", credit: 100 },
      ],
    },
    {
      lines: [
        { account: "Rent", debit: 30 },
        { account: "Cash", credit: 30 },
      ],
    },
  ];
  assert.equal(s.grade("accounting", cfg, { entries }).pct, 100);
  assert.ok(s.grade("accounting", cfg, { entries: [entries[0]] }).pct < 100);
  const tb = {
    mode: "trial_balance",
    expectedTotal: 500,
    expectedAccounts: [{ account: "Cash", side: "debit", amount: 500 }],
  };
  assert.equal(
    s.grade("accounting", tb, {
      trialBalance: [
        { account: "Cash", debit: 500 },
        { account: "Capital", credit: 500 },
      ],
    }).pct,
    100,
  );
  assert.ok(
    s.grade("accounting", tb, {
      trialBalance: [
        { account: "Cash", debit: 500 },
        { account: "Capital", credit: 400 },
      ],
    }).pct < 100,
  );
});
test("SKL010 business plan sections and break-even", () => {
  assert.equal(s.breakEvenUnits(1000, 50, 30), 50);
  assert.equal(s.breakEvenUnits(1000, 30, 30), null);
  const cfg = {
    sections: [{ key: "market", label: "Market", minWords: 5 }],
    financials: { minMarginPct: 30 },
  };
  const words = "we sell to students near campus daily";
  const g = s.grade("business_plan", cfg, {
    sections: { market: words },
    financials: { fixedCosts: 1000, price: 50, variableCost: 30, breakEvenUnits: 50 },
  });
  assert.equal(g.pct, 100);
  const bad = s.grade("business_plan", cfg, {
    sections: { market: "short" },
    financials: { fixedCosts: 1000, price: 50, variableCost: 30, breakEvenUnits: 10 },
  });
  assert.ok(bad.feedback.find((f) => f.id === "break-even" && !f.ok));
});
test("SKL011 data analysis statistics", () => {
  const xs = [2, 4, 4, 4, 5, 5, 7, 9];
  assert.equal(s.stat("mean", xs), 5);
  assert.equal(s.stat("median", xs), 4.5);
  assert.equal(s.stat("mode", xs), 4);
  assert.equal(s.stat("range", xs), 7);
  assert.equal(Math.round(s.stat("stdev", xs) * 1000) / 1000, 2.138);
  assert.equal(s.stat("percent_above", xs, 4), 50);
  const cfg = {
    dataset: xs,
    questions: [
      { id: "q1", fn: "mean" },
      { id: "q2", fn: "median", tolerance: 0.1 },
    ],
  };
  assert.equal(s.configProblem("data_analysis", cfg), null);
  assert.equal(s.grade("data_analysis", cfg, { q1: "5", q2: 4.5 }).pct, 100);
  assert.equal(s.grade("data_analysis", cfg, { q1: "x", q2: 4 }).pct, 0);
});
test("SKL012/013 programming spec, static checks and runner-result grading (nothing is executed)", () => {
  const cfg = {
    language: "python",
    entryPoint: "def add",
    tests: [
      { id: "t1", input: "1 2", expected: "3" },
      { id: "t2", input: "5 5", expected: "10", hidden: true, weight: 2 },
    ],
    timeoutSec: 3,
  };
  assert.equal(s.configProblem("programming", cfg), null);
  assert.equal(
    s.configProblem("programming", { ...cfg, language: "cobol" })?.startsWith("Languages"),
    true,
  );
  assert.equal(
    s.programmingSpecProblem({
      ...cfg,
      tests: [
        { id: "a", expected: 1 },
        { id: "a", expected: 2 },
      ],
    }),
    "Each test needs a unique id.",
  );
  assert.equal(s.staticChecks("import os\ndef add(a,b): return a+b", cfg).ok, false);
  assert.equal(s.staticChecks("def add(a,b): return a+b", cfg).ok, true);
  const g = s.grade("programming", cfg, {
    code: "def add(a,b): return a+b",
    runnerResults: [
      { testId: "t1", passed: true },
      { testId: "t2", passed: false, error: "got 9" },
    ],
  });
  assert.equal(g.score, 1);
  assert.equal(g.max, 3);
  assert.equal(g.feedback[1].message, "A hidden test failed.");
  assert.equal(s.grade("programming", cfg, { code: "def add(a,b): return a+b" }).score, 0);
  const pub = s.publicConfig("programming", cfg);
  assert.equal(pub.tests[1].expected, undefined);
  assert.equal(s.runnerPayload("x", cfg).tests[1].expected, "10");
  assert.equal(
    s.providerProblem({ name: "Judge", endpoint: "http://x" }),
    "The runner endpoint must be an https URL.",
  );
});
test("SKL016-020 attempts, mastery, grading override, access adjustments, report", () => {
  const st = s.attemptState({ maxAttempts: 3, timeLimitMins: null }, [
    { attemptNo: 1, finalScore: 4, maxScore: 10, submittedAt: new Date() },
    { attemptNo: 2, finalScore: 7, maxScore: 10, submittedAt: new Date() },
  ]);
  assert.equal(st.left, 1);
  assert.equal(st.bestPct, 70);
  assert.equal(st.trend, 30);
  assert.equal(st.nextAttemptNo, 3);
  const t0 = new Date("2026-11-08T10:00:00Z");
  assert.equal(
    s.elapsedProblem(t0, new Date("2026-11-08T10:40:00Z"), 30),
    "The time limit of 30 minutes was exceeded.",
  );
  assert.equal(s.elapsedProblem(t0, new Date("2026-11-08T10:40:00Z"), 30, 1.5), null);
  const m1 = s.updateMastery({ level: 0, attempts: 0 }, 95, "hard");
  assert.equal(m1.status, "proficient");
  const m3 = s.updateMastery({ level: 95, attempts: 2 }, 95, "hard");
  assert.equal(m3.status, "mastered");
  assert.equal(s.updateMastery({ level: 80, attempts: 4 }, 20, "easy").level, 65);
  assert.equal(s.finalGrade(5, 10, null).source, "auto");
  assert.equal(s.finalGrade(5, 10, { score: 12 }).problem, "The score must be between 0 and 10.");
  assert.equal(
    s.finalGrade(2, 10, { score: 9 }).problem,
    "A change of more than 30% of the maximum needs a feedback note.",
  );
  assert.equal(s.finalGrade(2, 10, { score: 9, feedback: "Good reasoning" }).problem, null);
  const a = s.accessAdjustments({ extraTimePct: 25, screenReader: true, captions: true }, 20);
  assert.equal(a.timeLimitMins, 25);
  assert.equal(a.dragDropReplacedByKeys, true);
  assert.equal(a.timerAnnouncements, true);
  const rep = s.practiceReport([
    {
      studentId: "a",
      activityId: "x",
      skill: "spreadsheets",
      kind: "spreadsheet",
      pct: 80,
      submittedAt: new Date(),
      durationSec: 600,
    },
    {
      studentId: "b",
      activityId: "x",
      skill: "spreadsheets",
      kind: "spreadsheet",
      pct: 40,
      submittedAt: new Date(),
      durationSec: 300,
    },
  ]);
  assert.equal(rep.avgPct, 60);
  assert.equal(rep.bySkill[0].passRatePct, 50);
  assert.equal(rep.avgMinutes, 7.5);
});
test("SKL002/003/004 lesson catalogue", () => {
  assert.equal(s.SKILL_LESSONS.length >= 6, true);
  const l = s.lessonByKey("dl-online-safety")!;
  assert.equal(s.gradeLessonQuiz(l, [1, 1]).passed, true);
  assert.equal(s.gradeLessonQuiz(l, [0, 0]).passed, false);
  assert.equal(s.trackProgress("research", ["rs-search-strategy"]).pct, 50);
  assert.equal(s.trackProgress("research", ["rs-search-strategy"]).next, "rs-notes-and-synthesis");
  for (const x of s.SKILL_LESSONS)
    for (const q of x.quiz) assert.ok(q.answer >= 0 && q.answer < q.options.length, x.key);
});
