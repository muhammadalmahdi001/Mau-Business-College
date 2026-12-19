// A45 TST021 — data privacy: secrets out of the audit log, scrubbed errors, pseudonymous exports.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import { scrubMetadata } from "./audit-scrub.js";
import { scrubError } from "./a44-dev-rules.js";
import { userRef } from "./a45-ai-rules.js";
const CODE = "TST021";
export const CHECKS: Check[] = [
  {
    name: "audit scrub drops nested secrets",
    run: () =>
      expect(
        !JSON.stringify(scrubMetadata({ a: { password: "x", list: [{ token: "t" }] } })).match(
          /password|token/,
        ),
        "secret kept",
      ),
  },
  {
    name: "errors hide bearer tokens",
    run: () => expect(!scrubError("Bearer abc.def.ghi").includes("abc.def.ghi"), "token visible"),
  },
  {
    name: "export pseudonym hides the id",
    run: () =>
      expect(
        userRef("user-1", "s") !== "user-1" && userRef("user-1", "s") === userRef("user-1", "s"),
        "pseudonym unstable or plain",
      ),
  },
];
/** TST021 — data privacy: secrets out of the audit log, scrubbed errors, pseudonymous exports. — where the pack stands: test file, test count, roles exercised, last recorded run. */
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
