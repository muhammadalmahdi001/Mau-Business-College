// A45 TST009 — content publication: lesson states, catalogue counts, unpublish reasons.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import { lessonBucket, unpublishProblem, CONTENT_ADMIN_ROLES } from "./content-admin-rules.js";
const CODE = "TST009";
export const CHECKS: Check[] = [
  {
    name: "pending review is its own bucket",
    run: () =>
      eq(
        lessonBucket({ isPublished: false, approvalStatus: "pending_review" }),
        "pendingReview",
        "bucket",
      ),
  },
  {
    name: "published lessons count as published",
    run: () =>
      eq(lessonBucket({ isPublished: true, approvalStatus: "approved" }), "published", "bucket"),
  },
  {
    name: "unpublish needs a reason",
    run: () =>
      expect(!!unpublishProblem({ isPublished: true }, "no"), "short reasons must be refused"),
  },
  {
    name: "learners are not content admins",
    run: () =>
      expect(
        !(CONTENT_ADMIN_ROLES as readonly string[]).includes("STUDENT"),
        "STUDENT is a content admin",
      ),
  },
];
/** TST009 — content publication: lesson states, catalogue counts, unpublish reasons. — where the pack stands: test file, test count, roles exercised, last recorded run. */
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
