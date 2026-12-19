// A45 TST034 — data import validation: templates, header mapping, row checks, duplicates and permissions.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import * as I from "./data-import-rules.js";
const CODE = "TST034";
export const CHECKS: Check[] = [
  {
    name: "templates match columns",
    run: () => {
      for (const e of Object.keys(I.ENTITIES) as I.Entity[])
        if (I.templateCsv(e).split("\n")[0] !== I.ENTITIES[e].columns.map((c) => c.name).join(","))
          return `template for ${e} differs`;
      return null;
    },
  },
  {
    name: "bad e-mail is caught",
    run: () =>
      expect(
        I.validateRow("students", {
          admissionNumber: "A",
          email: "x",
          firstName: "a",
          lastName: "b",
          programmeSlug: "p",
        }).some((p) => /e-mail/.test(p)),
        "bad email passed",
      ),
  },
  {
    name: "students cannot import",
    run: () => expect(!I.mayImport("STUDENT", "students"), "student may import"),
  },
  {
    name: "missing required columns are named",
    run: () =>
      expect(
        I.autoMap("students", ["Adm No"]).missingRequired.length > 0,
        "no missing columns reported",
      ),
  },
];
/** TST034 — data import validation: templates, header mapping, row checks, duplicates and permissions. — where the pack stands: test file, test count, roles exercised, last recorded run. */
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
