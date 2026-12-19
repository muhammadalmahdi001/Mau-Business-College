import test from "node:test";
import assert from "node:assert/strict";
import * as Q from "../src/lib/a33-qbn-rules.ts";

test("QBN014/016: reuse summary and exposure flags", () => {
  const s = Q.reuseSummary([
    { assessmentId: "a", courseId: "c1", at: new Date("2026-01-01"), sat: 10 },
    { assessmentId: "b", courseId: "c1", at: new Date("2026-03-01"), sat: 5 },
    { assessmentId: "b", courseId: "c2", at: null, sat: 0 },
  ]);
  assert.deepEqual(
    { ...s, lastUsedAt: s.lastUsedAt?.toISOString().slice(0, 10) },
    { assessments: 2, courses: 2, sittings: 15, lastUsedAt: "2026-03-01" },
  );
  assert.equal(Q.exposureRate(30, 40), 75);
  assert.equal(Q.exposureRate(1, 0), 0);
  assert.equal(Q.exposureFlag(75, 40), "overexposed");
  assert.equal(Q.exposureFlag(75, 10), "too_few_to_judge");
  assert.equal(Q.exposureFlag(40, 40), "ok");
});
test("QBN019: discrimination separates strong from weak candidates", () => {
  const good = Array.from({ length: 40 }, (_, i) => ({ total: i, correct: i >= 20 }));
  const g = Q.discrimination(good);
  assert.equal(g.flag, "good");
  assert.ok(g.d! > 0.9);
  assert.equal(g.p, 0.5);
  const bad = Array.from({ length: 40 }, (_, i) => ({ total: i, correct: i < 20 }));
  assert.equal(Q.discrimination(bad).flag, "negative");
  const flat = Array.from({ length: 40 }, (_, i) => ({ total: i, correct: i % 2 === 0 }));
  assert.ok(["poor", "fair"].includes(Q.discrimination(flat).flag));
  assert.equal(Q.discrimination(good.slice(0, 5)).flag, "too_few_to_judge");
  assert.equal(Q.discrimination([{ total: 1, correct: null }]).n, 0);
});
test("QBN020: distractor verdicts", () => {
  const picks = [
    ...Array.from({ length: 20 }, (_, i) => ({ answer: "A", total: 100 - i })),
    ...Array.from({ length: 10 }, (_, i) => ({ answer: "B", total: 30 - i })),
    ...Array.from({ length: 10 }, (_, i) => ({ answer: "C", total: 200 - i })),
    ...Array.from({ length: 1 }, () => ({ answer: "D", total: 5 })),
  ];
  const r = Object.fromEntries(
    Q.distractors(["A", "B", "C", "D"], "A", picks).map((x) => [x.option, x.verdict]),
  );
  assert.equal(r.A, "key_ok");
  assert.equal(r.B, "functioning");
  assert.equal(r.C, "attracts_strong_students");
  assert.equal(r.D, "not_functioning");
  assert.equal(
    Q.distractors(["A", "B"], "A", [{ answer: "A", total: 1 }])[1].verdict,
    "too_few_to_judge",
  );
});
test("QBN015: similarity and exact duplicates", () => {
  assert.ok(
    Q.similarity(
      "Which tool measures electrical current?",
      "What tool measures the electrical current",
    ) > 0.8,
  );
  assert.ok(Q.similarity("Define ohm's law", "Name three fire extinguisher types") < 0.2);
  assert.equal(
    Q.isExactDuplicate("Which tool measures current?", "which TOOL measures  current"),
    true,
  );
  assert.equal(
    Q.findDuplicates("Which tool measures electrical current?", [
      { id: "1", prompt: "What tool measures electrical current" },
      { id: "2", prompt: "Unrelated question about welding" },
    ])[0].id,
    "1",
  );
});
test("QBN010/021/022: reviewer rules and checklists", () => {
  assert.match(
    Q.reviewerAssignProblem({
      reviewerId: "a",
      authorId: "a",
      reviewerRole: "TRAINER",
      openForQuestion: 0,
    })!,
    /author/,
  );
  assert.match(
    Q.reviewerAssignProblem({
      reviewerId: "b",
      authorId: "a",
      reviewerRole: "STUDENT",
      openForQuestion: 0,
    })!,
    /staff/,
  );
  assert.match(
    Q.reviewerAssignProblem({
      reviewerId: "b",
      authorId: "a",
      reviewerRole: "TRAINER",
      openForQuestion: 3,
    })!,
    /three/,
  );
  assert.equal(
    Q.reviewerAssignProblem({
      reviewerId: "b",
      authorId: "a",
      reviewerRole: "TRAINER",
      openForQuestion: 1,
    }),
    null,
  );
  assert.match(
    Q.reviewDecisionProblem({ status: "pending", reviewerId: "r" }, "x", "approved", null)!,
    /someone else/,
  );
  assert.match(
    Q.reviewDecisionProblem(
      { status: "pending", reviewerId: "r" },
      "r",
      "changes_requested",
      "no",
    )!,
    /what must change/,
  );
  assert.equal(
    Q.reviewDecisionProblem({ status: "pending", reviewerId: "r" }, "r", "approved", null),
    null,
  );
  const all = Object.fromEntries(Q.FAIRNESS_ITEMS.map((k) => [k, true]));
  assert.deepEqual(Q.qualityReviewProblem({ kind: "fairness", checklist: all, note: null }), {
    problem: null,
    outcome: "pass",
  });
  assert.match(
    Q.qualityReviewProblem({
      kind: "fairness",
      checklist: { ...all, no_cultural_bias: false },
      note: "x",
    }).problem!,
    /Explain/,
  );
  assert.equal(
    Q.qualityReviewProblem({
      kind: "fairness",
      checklist: { ...all, no_cultural_bias: false },
      note: "Refers to a local holiday only some know",
    }).outcome,
    "concerns",
  );
  assert.match(
    Q.qualityReviewProblem({ kind: "accessibility", checklist: {}, note: null }).problem!,
    /missing/,
  );
  assert.match(
    Q.qualityReviewProblem({ kind: "other", checklist: {}, note: null }).problem!,
    /fairness or accessibility/,
  );
});
test("QBN030: access levels", () => {
  assert.equal(Q.levelAllows("review", "view"), true);
  assert.equal(Q.levelAllows("view", "author"), false);
  assert.equal(Q.levelAllows("author", "author"), true);
  assert.equal(Q.levelAllows("author", "review"), false);
  assert.match(
    Q.accessGrantProblem({ level: "owner", granteeRole: "TRAINER" })!,
    /view, author or review/,
  );
  assert.match(Q.accessGrantProblem({ level: "view", granteeRole: "STUDENT" })!, /Students/);
  assert.equal(Q.accessGrantProblem({ level: "author", granteeRole: "TRAINER" }), null);
});
test("QBN025/027: CSV import template parses and reports every bad row", () => {
  const ok = Q.rowsFromCsv(Q.importTemplateCsv());
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.rows[0].correctAnswer, "Ammeter");
  assert.deepEqual(ok.rows[0].tags, ["tools", "electrical"]);
  const csv = [
    "type,prompt,optionA,optionB,correct,marks",
    'mcq,"Which, if any, is a fuse rating?",5A,"7 ""amp""",B,2',
    "mcq,Short,x,y,A,1",
    "essay,Discuss the safe isolation procedure in detail,,,,0",
    'mcq,"Which is a fuse rating, again?",5A,7A,Z,1',
    'mcq,"Which, if any, is a fuse rating?",5A,7A,A,1',
  ].join("\n");
  const r = Q.rowsFromCsv(csv);
  assert.equal(r.rows[0].options[1], '7 "amp"');
  assert.equal(r.rows[0].correctAnswer, '7 "amp"');
  const msgs = r.errors.map((e) => `${e.line}:${e.message}`);
  assert.ok(msgs.some((m) => m.startsWith("3:The prompt is too short")));
  assert.ok(msgs.some((m) => m.startsWith("4:Marks must be")));
  assert.ok(msgs.some((m) => m.startsWith("5:An mcq needs")));
  assert.ok(
    msgs.some((m) => m.startsWith("6:This prompt repeats")),
    msgs.join("|"),
  );
  assert.match(Q.rowsFromCsv("type,prompt\nmcq,x")!.errors[0].message, /Missing column/);
  assert.match(Q.rowsFromCsv("")!.errors[0].message, /empty/);
});
test("QBN026: exports round-trip and escape", () => {
  const qs = [
    {
      id: "1",
      type: "mcq",
      prompt: "Pick: one = {x}",
      options: ["a", "b"],
      correctAnswer: "b",
      marks: 1,
      difficulty: "easy",
      topic: "T",
      tags: ["x", "y"],
      explanation: null,
    },
  ];
  const csv = Q.exportQuestions(qs, "csv")!.body;
  const back = Q.rowsFromCsv(csv);
  assert.deepEqual(back.errors, []);
  assert.equal(back.rows[0].correctAnswer, "b");
  assert.deepEqual(back.rows[0].tags, ["x", "y"]);
  const gift = Q.exportQuestions(qs, "gift")!.body;
  assert.match(gift, /Pick\\: one \\= \\\{x\\\}/);
  assert.match(gift, /~a/);
  assert.match(gift, /=b/);
  assert.equal(JSON.parse(Q.exportQuestions(qs, "json")!.body)[0].id, undefined);
  assert.equal(Q.exportQuestions(qs, "pdf"), null);
});
test("QBN028: bulk change rules and tag arithmetic", () => {
  assert.match(Q.bulkChangeProblem({}, 3)!, /at least one/);
  assert.match(Q.bulkChangeProblem({ difficulty: "easy" }, 0)!, /between 1 and 200/);
  assert.match(Q.bulkChangeProblem({ difficulty: "x" }, 3)!, /easy, medium or hard/);
  assert.match(Q.bulkChangeProblem({ marks: 0 }, 3)!, /Marks/);
  assert.equal(Q.bulkChangeProblem({ marks: 2 }, 3), null);
  assert.deepEqual(Q.applyBulkTags(["a", "b"], { addTags: ["C", "a"], removeTags: ["B"] }), [
    "a",
    "c",
  ]);
});
test("QBN035: coverage report finds uncovered, thin and unlinked", () => {
  const r = Q.coverageReport(
    [
      { id: "o1", code: "LO1" },
      { id: "o2", code: "LO2" },
      { id: "o3", code: "LO3" },
    ],
    [
      { outcomeId: "o1", marks: 18 },
      { outcomeId: "o2", marks: 1 },
      { outcomeId: null, marks: 1 },
    ],
    10,
  );
  assert.deepEqual(r.uncovered, ["LO3"]);
  assert.deepEqual(r.thin, ["LO2"]);
  assert.equal(r.unlinkedQuestions, 1);
  assert.equal(r.ok, false);
  assert.equal(
    Q.coverageReport([{ id: "o1", code: "LO1" }], [{ outcomeId: "o1", marks: 5 }], 10).ok,
    true,
  );
});
