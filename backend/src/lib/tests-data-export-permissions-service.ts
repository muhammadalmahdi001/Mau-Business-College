// A45 TST035 — data export permissions: who may export which evidence and what a bulk export carries.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import { requestProblem, allowedKinds, KINDS } from "./audit-pack-rules.js";
import { exportable } from "./export-authorization-service.js";
const CODE = "TST035";
export const CHECKS: Check[] = [
  {
    name: "learners cannot export",
    run: () => expect(allowedKinds("STUDENT").length === 0, "student has export kinds"),
  },
  {
    name: "auditors see every kind",
    run: () => eq(allowedKinds("AUDITOR").length, KINDS.length, "auditor kinds"),
  },
  {
    name: "registrar cannot export moderation",
    run: () =>
      expect(!allowedKinds("REGISTRAR").includes("moderation"), "registrar can export moderation"),
  },
  {
    name: "purpose is required",
    run: () =>
      expect(
        !!requestProblem(
          {
            kinds: ["learning"],
            from: new Date("2026-01-01"),
            to: new Date("2026-02-01"),
            purpose: "x",
          },
          "AUDITOR",
        ),
        "empty purpose accepted",
      ),
  },
  {
    name: "bulk exports carry no e-mail",
    run: () => expect(!exportable("students").includes("email"), "email exportable"),
  },
];
/** TST035 — data export permissions: who may export which evidence and what a bulk export carries. — where the pack stands: test file, test count, roles exercised, last recorded run. */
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
