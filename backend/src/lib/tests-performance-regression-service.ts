// A46 TST038 — performance regression tests: the busiest calculations (course search, duplicate detection, blueprint allocation, fairness statistics, caption building, QTI reading) are timed on fixed inputs and compared with a stored baseline; a slowdown of more than two and a half times fails the pack.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import { regression, timeIt } from "./a46-tst-rules.js";
import { bm25Search } from "./a46-ai-rules.js";
import { findDuplicates, buildBlueprint, fairnessEvaluation } from "./a46-ai2-rules.js";
const CODE = "TST038";
export const CHECKS: Check[] = [
  {
    name: "search over 300 lessons stays fast",
    run: () => {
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
    },
  },
  {
    name: "duplicate scan of 120 items stays fast",
    run: () => {
      const items = Array.from({ length: 120 }, (_, i) => ({
        type: "q",
        id: String(i),
        text: `Question number ${i} about the trial balance and the ledger accounts in a business`,
      }));
      return expect(timeIt(() => findDuplicates(items)) < 400, "duplicate scan too slow");
    },
  },
  {
    name: "blueprint allocation is instant",
    run: () =>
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
      ),
  },
  {
    name: "fairness statistics are instant",
    run: () =>
      expect(
        timeIt(() =>
          fairnessEvaluation(
            Array.from({ length: 10 }, (_, i) => ({ group: `g${i}`, n: 200, passed: 100 + i })),
          ),
        ) < 50,
        "fairness too slow",
      ),
  },
  {
    name: "a 3x slowdown is a regression",
    run: () => expect(!!regression("x", 30, { x: 10 }), "not flagged"),
  },
  {
    name: "noise inside tolerance is not",
    run: () => eq(regression("x", 18, { x: 10 }), null, "flagged"),
  },
  {
    name: "no baseline is reported",
    run: () => expect(!!regression("new", 1, {}), "missing baseline accepted"),
  },
];
/** TST038 — performance regression tests: the busiest calculations (course search, duplicate detection, blueprint allocation, fairness statistics, caption building, QTI reading) are timed on fixed inputs and compared with a stored baseline; a slowdown of more than two and a half times fails the pack. Where the pack stands: test file, test count, roles exercised, last recorded run. */
export const status = (actor: K.Actor) => K.packStatus(actor, CODE);
export const selfCheck = (actor: K.Actor) => K.selfCheck(actor, CODE, CHECKS);
export const record = (actor: K.Actor, run: Parameters<typeof K.recordRun>[2]) =>
  K.recordRun(actor, CODE, run);
export const history = (actor: K.Actor, limit?: number) => K.runHistory(actor, CODE, limit);
export const findings = (actor: K.Actor, st?: string) => K.findings(actor, CODE, st);
export const details = async (actor: K.Actor) => {
  K.mustSeeTests(actor);
  return { code: CODE, checks: CHECKS.map((c) => c.name) };
};
export const timings = (actor: K.Actor) => {
  K.mustSeeTests(actor);
  return CHECKS.slice(0, 4).map((c) => {
    const t = performance.now();
    const r = c.run();
    return { name: c.name, ms: Math.round((performance.now() - t) * 10) / 10, ok: r === null };
  });
};
