// A46 TST028 — examination peak-load tests: 500 students starting an exam within a minute, saving every 30 seconds and submitting together must keep the 95th-percentile under 2.5 s with under 0.5% errors (scripts/tst/load.mjs --mode exam); the request plan and verdict are tested here. Needs a test server, an exam and 500 test accounts.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import { loadVerdict, summarise, examPeakPlan, PEAK_BUDGET } from "./a46-tst-rules.js";
const CODE = "TST028";
export const CHECKS: Check[] = [
  {
    name: "plan counts every request",
    run: () => {
      const p = examPeakPlan(500, 120);
      return all(
        eq(p.starts, 500, "starts"),
        eq(p.saves, (120 * 2 * 500) / 1, "saves"),
        eq(p.total, p.starts + p.saves + p.submits, "total"),
      );
    },
  },
  {
    name: "peak rate is starts plus submits",
    run: () => eq(examPeakPlan(600, 60).peakRps, 15, "peakRps"),
  },
  {
    name: "steady rate is saves over the interval",
    run: () => eq(examPeakPlan(300, 60, 30).steadyRps, 10, "steadyRps"),
  },
  {
    name: "a healthy peak passes",
    run: () =>
      eq(
        loadVerdict(summarise(Array(5000).fill(900), 5, 500, 120), PEAK_BUDGET).pass,
        true,
        "pass",
      ),
  },
  {
    name: "half a percent errors is the limit",
    run: () =>
      expect(
        !loadVerdict(summarise(Array(990).fill(100), 10, 500, 120), PEAK_BUDGET).pass,
        "1% errors passed",
      ),
  },
  {
    name: "under 500 users fails",
    run: () =>
      expect(
        !loadVerdict(summarise(Array(900).fill(100), 0, 300, 120), PEAK_BUDGET).pass,
        "300 users passed",
      ),
  },
];
/** TST028 — examination peak-load tests: 500 students starting an exam within a minute, saving every 30 seconds and submitting together must keep the 95th-percentile under 2.5 s with under 0.5% errors (scripts/tst/load.mjs --mode exam); the request plan and verdict are tested here. Needs a test server, an exam and 500 test accounts. Where the pack stands: test file, test count, roles exercised, last recorded run. */
export const status = (actor: K.Actor) => K.packStatus(actor, CODE, { black: true });
export const selfCheck = (actor: K.Actor) => K.selfCheck(actor, CODE, CHECKS);
export const record = (actor: K.Actor, run: Parameters<typeof K.recordRun>[2]) =>
  K.recordRun(actor, CODE, run);
export const history = (actor: K.Actor, limit?: number) => K.runHistory(actor, CODE, limit);
export const findings = (actor: K.Actor, st?: string) => K.findings(actor, CODE, st);
export const details = async (actor: K.Actor) => {
  K.mustSeeTests(actor);
  return { code: CODE, checks: CHECKS.map((c) => c.name), black: true, needs: NEEDS };
};
export const NEEDS =
  "a test server, one exam and 500 throwaway student accounts; run BASE_URL=... node scripts/tst/load.mjs --mode exam --users 500 --seconds 300 --assessment ID";
