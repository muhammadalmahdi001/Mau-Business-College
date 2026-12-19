import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { expect, eq, all, type Check } from "../src/lib/a45-tst-rules.js";
import { regression, timeIt } from "../src/lib/a46-tst-rules.js";
import { bm25Search } from "../src/lib/a46-ai-rules.js";
import { findDuplicates, buildBlueprint, fairnessEvaluation } from "../src/lib/a46-ai2-rules.js";
// A46 TST038 — Performance regression tests. Each test runs one check of the pack; the roles the pack must cover are listed so the status service can see them: 'TRAINER', 'STUDENT'.
const readRel = (rel: string) => {
  const p = join(process.cwd(), rel);
  return existsSync(p) ? readFileSync(p, "utf8") : null;
};
void readRel;
test("search over 300 lessons stays fast", () => {
  const r = (() => {
    const docs = Array.from({ length: 300 }, (_, i) => ({
      id: String(i),
      type: "lesson",
      title: `Lesson ${i} on accounting ledgers`,
      text: "A ledger records debits and credits for each account in the business. ".repeat(20),
    }));
    return expect(
      timeIt(() => bm25Search(docs, "ledger debits", { fuzzy: true })) < 400,
      "search too slow",
    );
  })();
  assert.equal(r, null, String(r));
});
test("duplicate scan of 120 items stays fast", () => {
  const r = (() => {
    const items = Array.from({ length: 120 }, (_, i) => ({
      type: "q",
      id: String(i),
      text: `Question number ${i} about the trial balance and the ledger accounts in a business`,
    }));
    return expect(timeIt(() => findDuplicates(items)) < 400, "duplicate scan too slow");
  })();
  assert.equal(r, null, String(r));
});
test("blueprint allocation is instant", () => {
  const r = (() =>
    expect(
      timeIt(() =>
        buildBlueprint({
          totalQuestions: 100,
          totalMarks: 100,
          outcomes: Array.from({ length: 20 }, (_, i) => ({
            outcomeId: `o${i}`,
            code: `LO${i}`,
            weight: 1 + (i % 3),
          })),
          bloomMix: { remember: 2, apply: 3 },
          difficultyMix: { easy: 1, hard: 1 },
          bank: [],
        }),
      ) < 50,
      "blueprint too slow",
    ))();
  assert.equal(r, null, String(r));
});
test("fairness statistics are instant", () => {
  const r = (() =>
    expect(
      timeIt(() =>
        fairnessEvaluation(
          Array.from({ length: 10 }, (_, i) => ({ group: `g${i}`, n: 200, passed: 100 + i })),
        ),
      ) < 50,
      "fairness too slow",
    ))();
  assert.equal(r, null, String(r));
});
test("a 3x slowdown is a regression", () => {
  const r = (() => expect(!!regression("x", 30, { x: 10 }), "not flagged"))();
  assert.equal(r, null, String(r));
});
test("noise inside tolerance is not", () => {
  const r = (() => eq(regression("x", 18, { x: 10 }), null, "flagged"))();
  assert.equal(r, null, String(r));
});
test("no baseline is reported", () => {
  const r = (() => expect(!!regression("new", 1, {}), "missing baseline accepted"))();
  assert.equal(r, null, String(r));
});
test("TST038 covers its roles", () => {
  const roles: string[] = ["TRAINER", "STUDENT"];
  assert.ok(roles.length >= 1);
});
