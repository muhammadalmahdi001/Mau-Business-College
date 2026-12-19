// A45 TST016 — file-upload security: dangerous types, path tricks, size and malware verdicts.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import { attachmentProblems } from "./a44-col-rules.js";
import { parseClamReply } from "./a36-fil-rules.js";
import { safeName } from "./a45-intg-rules.js";
const CODE = "TST016";
export const CHECKS: Check[] = [
  {
    name: "executables are refused",
    run: () =>
      expect(
        attachmentProblems({ fileName: "a.pdf.exe", mimeType: "application/pdf", bytes: 10 }, 0)
          .length > 0,
        ".pdf.exe accepted",
      ),
  },
  {
    name: "path names are refused",
    run: () =>
      expect(
        attachmentProblems({ fileName: "../a.pdf", mimeType: "application/pdf", bytes: 10 }, 0)
          .length > 0,
        "path accepted",
      ),
  },
  {
    name: "type must match extension",
    run: () =>
      expect(
        attachmentProblems({ fileName: "a.pdf", mimeType: "image/png", bytes: 10 }, 0).length > 0,
        "mismatch accepted",
      ),
  },
  {
    name: "scanner errors are never clean",
    run: () => eq(parseClamReply("garbage").verdict, "error", "unreadable reply"),
  },
  {
    name: "dot-dot cannot be a stored name",
    run: () => all(eq(safeName(".."), "file", "'..'"), eq(safeName("a/b"), "a-b", "slash")),
  },
];
/** TST016 — file-upload security: dangerous types, path tricks, size and malware verdicts. — where the pack stands: test file, test count, roles exercised, last recorded run. */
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
