// A46 TST019 — AI provider failure tests: with providers that time out, error, rate-limit or answer with garbage, the gateway moves to the next provider, ends with a plain fallback message, never leaks internals, and the kill switch and failover order behave.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import { simulateFailover, classifyFailure, FALLBACK_MESSAGE_OK } from "./a46-tst-rules.js";
import { failoverOrder } from "./a45-ai-rules.js";
import { OUTPUT_BLOCKED_MESSAGE } from "./ai-provider-rules.js";
const CODE = "TST019";
export const CHECKS: Check[] = [
  {
    name: "failover reaches a working provider",
    run: () =>
      eq(
        simulateFailover([
          { name: "a", behaviour: "timeout" },
          { name: "b", behaviour: "error500" },
          { name: "c", behaviour: "ok" },
        ]).answeredBy,
        "c",
        "answeredBy",
      ),
  },
  {
    name: "all providers down uses the fallback",
    run: () => {
      const r = simulateFailover([
        { name: "a", behaviour: "timeout" },
        { name: "b", behaviour: "rate_limit" },
      ]);
      return all(
        eq(r.answeredBy, null, "answeredBy"),
        eq(r.fallbackUsed, true, "fallbackUsed"),
        eq(r.failed.length, 2, "failed"),
      );
    },
  },
  {
    name: "garbage and empty answers count as failures",
    run: () =>
      all(
        eq(classifyFailure("garbage").failover, true, "garbage"),
        eq(classifyFailure("empty").reason, "bad_output", "empty"),
      ),
  },
  {
    name: "rate limits are not retried",
    run: () => eq(classifyFailure("rate_limit").retryable, false, "retryable"),
  },
  {
    name: "an open circuit moves a provider to the back",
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
  {
    name: "unkeyed providers are never tried",
    run: () =>
      expect(
        !failoverOrder(
          ["a", "b"],
          [
            { provider: "a", keyed: false, approved: true, circuit: "closed" },
            { provider: "b", keyed: true, approved: true, circuit: "closed" },
          ],
        ).order.includes("a"),
        "unkeyed provider in order",
      ),
  },
  {
    name: "fallback text is safe to show",
    run: () =>
      all(
        expect(FALLBACK_MESSAGE_OK(OUTPUT_BLOCKED_MESSAGE), "blocked-output message not user safe"),
        expect(
          !FALLBACK_MESSAGE_OK("TypeError: undefined is not a function at stack"),
          "internals allowed",
        ),
      ),
  },
];
/** TST019 — AI provider failure tests: with providers that time out, error, rate-limit or answer with garbage, the gateway moves to the next provider, ends with a plain fallback message, never leaks internals, and the kill switch and failover order behave. Where the pack stands: test file, test count, roles exercised, last recorded run. */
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
