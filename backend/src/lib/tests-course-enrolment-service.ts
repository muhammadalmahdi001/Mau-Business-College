// A45 TST008 — course enrolment: status moves, reasons, windows and access.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import {
  transitionProblem,
  requiresReason,
  windowState,
  HOLD_REASONS,
} from "./enrolment-ops-rules.js";
import { enrollmentGrantsAccess } from "./enrolment-rules.js";
const CODE = "TST008";
export const CHECKS: Check[] = [
  {
    name: "legal move in_progress to completed",
    run: () => eq(transitionProblem("in_progress", "completed"), null, "should be allowed"),
  },
  {
    name: "completed cannot reopen",
    run: () =>
      expect(
        !!transitionProblem("completed", "in_progress"),
        "completed enrolments must not go back to in progress",
      ),
  },
  {
    name: "withdrawing needs a reason",
    run: () =>
      expect(
        requiresReason("withdrawn") && requiresReason("failed") && !requiresReason("completed"),
        "reason rule changed",
      ),
  },
  {
    name: "withdrawn learners lose access",
    run: () =>
      all(
        eq(enrollmentGrantsAccess("withdrawn"), false, "withdrawn"),
        eq(enrollmentGrantsAccess("completed"), true, "completed"),
      ),
  },
  {
    name: "closed window is closed",
    run: () =>
      eq(windowState({ startsAt: null, endsAt: new Date(0) }, new Date()), "ended", "window state"),
  },
  {
    name: "hold reasons exist",
    run: () => expect(Object.keys(HOLD_REASONS).length > 0, "no hold reasons"),
  },
];
/** TST008 — course enrolment: status moves, reasons, windows and access. — where the pack stands: test file, test count, roles exercised, last recorded run. */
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
