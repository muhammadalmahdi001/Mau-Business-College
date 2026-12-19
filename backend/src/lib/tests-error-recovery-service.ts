// A45 TST033 — error recovery: retry backoff, error grouping and provider failover.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import { afterFailure, backoffMs } from "./a35-com-rules.js";
import { fingerprint, isRegression } from "./a44-dev-rules.js";
import { failoverOrder } from "./a45-ai-rules.js";
const CODE = "TST033";
export const CHECKS: Check[] = [
  { name: "backoff grows", run: () => expect(backoffMs(3) > backoffMs(2), "backoff did not grow") },
  {
    name: "retries end",
    run: () => eq(afterFailure(9, "transient" as never, new Date()).status, "dead", "dead"),
  },
  {
    name: "ids do not split an error group",
    run: () =>
      eq(
        fingerprint("user 5f8a9b1c2d3e4f5a6b7c8d9e", "at a"),
        fingerprint("user 0a1b2c3d4e5f60718293a4b5", "at a"),
        "grouping",
      ),
  },
  {
    name: "resolved errors that return are regressions",
    run: () => expect(isRegression("resolved"), "not a regression"),
  },
  {
    name: "failover prefers a healthy provider",
    run: () =>
      eq(
        failoverOrder(
          ["a", "b"],
          [
            { provider: "a", keyed: true, approved: true, circuit: "open", consecutiveFailures: 9 },
            { provider: "b", keyed: true, approved: true, circuit: "closed" },
          ],
        ).order[0],
        "b",
        "order",
      ),
  },
];
/** TST033 — error recovery: retry backoff, error grouping and provider failover. — where the pack stands: test file, test count, roles exercised, last recorded run. */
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
