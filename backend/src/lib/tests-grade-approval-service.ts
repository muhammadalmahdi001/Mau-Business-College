// A45 TST014 — grade approval: who may change marks and the four-eyes chain.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import { decideGrading } from "./grade-rules.js";
import { advanceProblem, NEXT_STAGE } from "./results-approval-rules.js";
const CODE = "TST014";
export const CHECKS: Check[] = [
  {
    name: "approved marks are locked",
    run: () =>
      eq(
        (
          decideGrading({ role: "SUPER_ADMIN", teaches: true, resultsApprovedAt: new Date() }) as {
            ok: boolean;
          }
        ).ok,
        false,
        "locked",
      ),
  },
  {
    name: "trainers are frozen out during review",
    run: () =>
      eq(
        (
          decideGrading({
            role: "TRAINER",
            teaches: true,
            resultsApprovedAt: null,
            resultsSubmittedForApprovalAt: new Date(),
          }) as { ok: boolean }
        ).ok,
        false,
        "frozen",
      ),
  },
  {
    name: "submitter cannot examine",
    run: () =>
      expect(
        !!advanceProblem(
          {
            currentStage: "SUBMITTED",
            submittedBy: "a",
            examiner1Id: null,
            examiner2Id: null,
            rejectionReason: null,
            isApproved: false,
          },
          { id: "a", role: "EXAMINATION_OFFICER" },
        ),
        "self-approval allowed",
      ),
  },
  {
    name: "final sign-off is QA only",
    run: () =>
      expect(
        !!advanceProblem(
          {
            currentStage: "EXAMINER_2",
            submittedBy: "a",
            examiner1Id: "b",
            examiner2Id: "c",
            rejectionReason: null,
            isApproved: false,
          },
          { id: "d", role: "REGISTRAR" },
        ),
        "registrar could sign off",
      ),
  },
  { name: "stages are ordered", run: () => eq(NEXT_STAGE.EXAMINER_2, "PUBLISHED", "last stage") },
];
/** TST014 — grade approval: who may change marks and the four-eyes chain. — where the pack stands: test file, test count, roles exercised, last recorded run. */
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
