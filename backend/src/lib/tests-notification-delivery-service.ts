// A45 TST017 — notification delivery: state machine, retry backoff and audiences.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import { canMove, backoffMs, afterFailure, MAX_ATTEMPTS } from "./a35-com-rules.js";
import { audienceProblem, mayBroadcast } from "./notification-audience-rules.js";
const CODE = "TST017";
export const CHECKS: Check[] = [
  {
    name: "sent cannot be re-queued",
    run: () => expect(!canMove("sent", "queued"), "sent moved to queued"),
  },
  { name: "backoff is capped at 6 hours", run: () => eq(backoffMs(30), 6 * 3_600_000, "cap") },
  {
    name: "bounces are not retried",
    run: () => eq(afterFailure(1, "bounce", new Date()).status, "bounced", "bounce"),
  },
  {
    name: "attempts end in dead letters",
    run: () =>
      eq(afterFailure(MAX_ATTEMPTS, "transient" as never, new Date()).status, "dead", "dead"),
  },
  {
    name: "students cannot broadcast",
    run: () =>
      all(
        expect(!mayBroadcast("STUDENT"), "student can broadcast"),
        expect(!!audienceProblem({ kind: "roles", roles: ["NOPE"] }), "bad role accepted"),
      ),
  },
];
/** TST017 — notification delivery: state machine, retry backoff and audiences. — where the pack stands: test file, test count, roles exercised, last recorded run. */
export const status = (actor: K.Actor) => K.packStatus(actor, CODE, { black: true });
export const selfCheck = (actor: K.Actor) => K.selfCheck(actor, CODE, CHECKS);
export const record = (actor: K.Actor, run: Parameters<typeof K.recordRun>[2]) =>
  K.recordRun(actor, CODE, run);
export const history = (actor: K.Actor, limit?: number) => K.runHistory(actor, CODE, limit);
export const findings = (actor: K.Actor, st?: string) => K.findings(actor, CODE, st);
export const details = async (actor: K.Actor) => {
  K.mustSeeTests(actor);
  return { code: CODE, checks: CHECKS.map((c) => c.name) };
};
