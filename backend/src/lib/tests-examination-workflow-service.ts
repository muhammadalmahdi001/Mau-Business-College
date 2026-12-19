// A46 TST012 — examination workflow tests: the path from setting an exam to proctoring consent, attempt, extra time, session states and results hold together (consent blocks an attempt, an approved alternative lifts it, timing includes accommodations, launch tokens are single purpose).
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import {
  consentState,
  signLaunch,
  verifyLaunch,
  launchClaims,
  sessionTransition,
  altDecisionProblem,
  altExtraMinutes,
  checkBrowser,
  sebHash,
} from "./a46-int-rules.js";
import { attemptEndsAt } from "./exam-rules.js";
const CODE = "TST012";
export const CHECKS: Check[] = [
  {
    name: "no consent blocks, acceptance allows",
    run: () =>
      all(
        eq(consentState(2, []), "needed", "none"),
        eq(consentState(2, [{ version: 2, withdrawnAt: null }]), "accepted", "accepted"),
      ),
  },
  {
    name: "a changed notice makes consent stale",
    run: () => eq(consentState(3, [{ version: 2, withdrawnAt: null }]), "stale", "stale"),
  },
  {
    name: "withdrawn consent blocks again",
    run: () =>
      eq(consentState(2, [{ version: 2, withdrawnAt: new Date() }]), "withdrawn", "withdrawn"),
  },
  {
    name: "launch token round trip and expiry",
    run: () => {
      const t = signLaunch("s", launchClaims("j", "a", "u", 1000));
      return all(
        expect(verifyLaunch("s", t, 1100).ok, "valid token refused"),
        expect(!verifyLaunch("s", t, 5000).ok, "expired token accepted"),
        expect(!verifyLaunch("other", t, 1100).ok, "wrong secret accepted"),
      );
    },
  },
  {
    name: "session states only move forward",
    run: () =>
      all(
        eq(sessionTransition("issued", "launched"), null, "issued->launched"),
        expect(!!sessionTransition("completed", "launched"), "completed reopened"),
      ),
  },
  {
    name: "alternatives need a named arrangement",
    run: () =>
      all(
        expect(!!altDecisionProblem({ decision: "approved" }), "approval without kind"),
        eq(altDecisionProblem({ decision: "approved", kind: "oral_viva" }), null, "ok"),
      ),
  },
  {
    name: "extra time follows the arrangement",
    run: () =>
      all(
        eq(altExtraMinutes("invigilator_with_extra_time", 120), 30, "25%"),
        eq(altExtraMinutes("oral_viva", 120), 0, "none"),
      ),
  },
  {
    name: "only the approved exam browser opens",
    run: () =>
      all(
        eq(
          checkBrowser({
            userAgent: "Mozilla SEB/3.5",
            url: "https://x/y",
            headerHash: sebHash("https://x/y", "abcdef0123456789"),
            allowed: ["seb"],
            configKeys: ["abcdef0123456789"],
          }).ok,
          true,
          "seb",
        ),
        eq(
          checkBrowser({
            userAgent: "Chrome",
            url: "https://x/y",
            allowed: ["seb"],
            configKeys: [],
          }).ok,
          false,
          "chrome",
        ),
      ),
  },
  {
    name: "accommodation time extends the sitting",
    run: () => {
      const a = { durationMinutes: 60, closesAt: null, scheduledAt: null } as never;
      const s = new Date("2027-01-01T08:00:00Z");
      const e = attemptEndsAt(a, s, 15, null);
      return expect(!!e && e.getTime() - s.getTime() === 75 * 60_000, "extra time not applied");
    },
  },
];
/** TST012 — examination workflow tests: the path from setting an exam to proctoring consent, attempt, extra time, session states and results hold together (consent blocks an attempt, an approved alternative lifts it, timing includes accommodations, launch tokens are single purpose). Where the pack stands: test file, test count, roles exercised, last recorded run. */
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
