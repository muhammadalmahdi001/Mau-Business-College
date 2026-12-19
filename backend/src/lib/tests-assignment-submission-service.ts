// A45 TST010 — assignment submission: attachments, late tiers, drafts and media.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import {
  attachmentProblem,
  lateTier,
  draftSaveProblem,
  MEDIA_LIMITS,
} from "./a33-assignment-rules.js";
const CODE = "TST010";
export const CHECKS: Check[] = [
  {
    name: "attachment limit of ten",
    run: () =>
      expect(
        !!attachmentProblem({ kind: "file", name: "a", ref: "r", sizeBytes: 1 }, 10),
        "11th attachment accepted",
      ),
  },
  {
    name: "links must be http(s)",
    run: () =>
      expect(
        !!attachmentProblem(
          { kind: "link", name: "a", ref: "javascript:alert(1)", sizeBytes: null },
          0,
        ),
        "javascript: link accepted",
      ),
  },
  {
    name: "late over seven days goes to the registrar",
    run: () => all(eq(lateTier(7), "TRAINER", "7 days"), eq(lateTier(8), "REGISTRAR", "8 days")),
  },
  {
    name: "stale draft revisions are refused",
    run: () =>
      expect(
        !!draftSaveProblem({ text: "x", fileCount: 0, expectedRevision: 1, currentRevision: 2 }),
        "stale save accepted",
      ),
  },
  {
    name: "media limits are set",
    run: () =>
      expect(
        MEDIA_LIMITS.audio.bytes > 0 && MEDIA_LIMITS.video.bytes > MEDIA_LIMITS.audio.bytes,
        "limits missing",
      ),
  },
];
/** TST010 — assignment submission: attachments, late tiers, drafts and media. — where the pack stands: test file, test count, roles exercised, last recorded run. */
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
