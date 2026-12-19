// A45 TST020 — AI access control: kill switch, course switch, assessment policy, resources, tools, abuse and privacy.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import * as A from "./a45-ai-rules.js";
const CODE = "TST020";
export const CHECKS: Check[] = [
  {
    name: "kill switch blocks",
    run: () =>
      eq(
        A.killDecision([{ scope: "all", target: "*", engaged: true }], { feature: "tutor" })
          .blocked,
        true,
        "all scope",
      ),
  },
  {
    name: "course switch off blocks",
    run: () =>
      eq(
        A.availabilityDecision({
          courseSwitch: { enabled: false, allowedFeatures: [] },
          feature: "tutor",
        }).allowed,
        false,
        "course off",
      ),
  },
  {
    name: "assessment none blocks while sitting",
    run: () =>
      eq(
        A.assessmentDecision({
          policy: { mode: "none", allowedFeatures: [], windowStart: null, windowEnd: null },
          feature: "tutor",
          sitting: true,
          now: new Date(),
        }).allowed,
        false,
        "assessment",
      ),
  },
  {
    name: "grades are closed by default",
    run: () => eq(A.resourceDecision([], "grades", "STUDENT").allowed, false, "grades"),
  },
  {
    name: "unknown tool is denied",
    run: () => eq(A.toolDecision(null, {}).decision, "deny", "tool"),
  },
  {
    name: "personal data is redacted",
    run: () =>
      expect(
        !A.privacyDecision("redact", "mail a@b.co").text.includes("a@b.co"),
        "email passed through",
      ),
  },
];
/** TST020 — AI access control: kill switch, course switch, assessment policy, resources, tools, abuse and privacy. — where the pack stands: test file, test count, roles exercised, last recorded run. */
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
