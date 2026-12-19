// A46 TST027 — concurrent-user load tests: 200 simultaneous users for at least 30 seconds against a test server must keep the 95th-percentile response under 1.5 s with under 1% errors (scripts/tst/load.mjs); the verdict rules are tested here. Needs a test server and test accounts to generate load.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import { loadVerdict, summarise, percentile, LOAD_BUDGET } from "./a46-tst-rules.js";
const CODE = "TST027";
export const CHECKS: Check[] = [
  {
    name: "percentiles",
    run: () =>
      all(
        eq(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50), 5, "p50"),
        eq(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95), 10, "p95"),
      ),
  },
  {
    name: "a healthy run passes",
    run: () =>
      eq(loadVerdict(summarise(Array(1000).fill(300), 2, 250, 60), LOAD_BUDGET).pass, true, "pass"),
  },
  {
    name: "slow responses fail",
    run: () =>
      expect(
        loadVerdict(summarise(Array(1000).fill(2500), 0, 250, 60), LOAD_BUDGET).problems.some((p) =>
          /p95/.test(p),
        ),
        "slow passed",
      ),
  },
  {
    name: "too many errors fail",
    run: () =>
      expect(
        loadVerdict(summarise(Array(90).fill(100), 10, 250, 60), LOAD_BUDGET).problems.some((p) =>
          /Error rate/.test(p),
        ),
        "errors passed",
      ),
  },
  {
    name: "too few users fail",
    run: () =>
      expect(
        loadVerdict(summarise(Array(100).fill(100), 0, 50, 60), LOAD_BUDGET).problems.some((p) =>
          /users/.test(p),
        ),
        "few users passed",
      ),
  },
  {
    name: "a short run fails",
    run: () =>
      expect(
        loadVerdict(summarise(Array(100).fill(100), 0, 250, 10), LOAD_BUDGET).problems.some((p) =>
          /30 seconds/.test(p),
        ),
        "short run passed",
      ),
  },
];
/** TST027 — concurrent-user load tests: 200 simultaneous users for at least 30 seconds against a test server must keep the 95th-percentile response under 1.5 s with under 1% errors (scripts/tst/load.mjs); the verdict rules are tested here. Needs a test server and test accounts to generate load. Where the pack stands: test file, test count, roles exercised, last recorded run. */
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
  "a test server, throwaway accounts (tokens.json) and a machine to generate load; run BASE_URL=... node scripts/tst/load.mjs --mode load --users 200 --seconds 60";
export const judge = (
  actor: K.Actor,
  report: Parameters<typeof summarise>[0] extends never
    ? never
    : {
        users: number;
        durationSec: number;
        requests: number;
        errors: number;
        p50: number;
        p95: number;
        p99: number;
        rps: number;
      },
) => {
  K.mustSeeTests(actor);
  return loadVerdict(report, LOAD_BUDGET);
};
