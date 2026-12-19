// A46 TST024 — mobile responsiveness tests: the page shell must have a viewport meta tag and allow zoom, fixed widths over 480 px and tables outside scroll containers are flagged in the source, and scripts/tst/browser-suite.mjs mobile loads five phone, tablet and desktop sizes looking for sideways scrolling and tiny touch targets. Needs a browser and the running frontend for the rendered checks.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import { htmlProblems, scanResponsive, horizontalOverflow, VIEWPORTS } from "./a46-tst-rules.js";
const CODE = "TST024";
export const CHECKS: Check[] = [
  {
    name: "good page shell has no problems",
    run: () =>
      eq(
        htmlProblems(
          '<html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>X</title></head></html>',
        ),
        [],
        "problems",
      ),
  },
  {
    name: "missing viewport is caught",
    run: () =>
      expect(
        htmlProblems("<html lang='en'><title>X</title></html>").some((p) => /viewport/i.test(p)),
        "not caught",
      ),
  },
  {
    name: "disabled zoom is caught",
    run: () =>
      expect(
        htmlProblems(
          '<html lang="en"><meta name="viewport" content="width=device-width, user-scalable=no"><title>X</title>',
        ).some((p) => /zoom/i.test(p)),
        "not caught",
      ),
  },
  {
    name: "fixed wide width is flagged",
    run: () => eq(scanResponsive("x.tsx", '<div className="w-[900px]">').length, 1, "count"),
  },
  {
    name: "table without scroll container is flagged",
    run: () =>
      eq(scanResponsive("x.tsx", "<div><table></table></div>")[0]?.rule, "table-scroll", "rule"),
  },
  {
    name: "table in scroll container passes",
    run: () =>
      eq(
        scanResponsive("x.tsx", '<div className="overflow-x-auto"><table></table></div>').length,
        0,
        "count",
      ),
  },
  {
    name: "overflow detection",
    run: () =>
      all(
        eq(horizontalOverflow({ scrollWidth: 500, clientWidth: 390 }), true, "over"),
        eq(horizontalOverflow({ scrollWidth: 390, clientWidth: 390 }), false, "fits"),
      ),
  },
  {
    name: "the smallest phone is covered",
    run: () =>
      expect(
        VIEWPORTS.some((v) => v.w <= 360),
        "no 360px viewport",
      ),
  },
];
/** TST024 — mobile responsiveness tests: the page shell must have a viewport meta tag and allow zoom, fixed widths over 480 px and tables outside scroll containers are flagged in the source, and scripts/tst/browser-suite.mjs mobile loads five phone, tablet and desktop sizes looking for sideways scrolling and tiny touch targets. Needs a browser and the running frontend for the rendered checks. Where the pack stands: test file, test count, roles exercised, last recorded run. */
export const status = (actor: K.Actor) => K.packStatus(actor, CODE, { black: true });
export const selfCheck = (actor: K.Actor) => K.selfCheck(actor, CODE, CHECKS);
export const record = (actor: K.Actor, run: Parameters<typeof K.recordRun>[2]) =>
  K.recordRun(actor, CODE, run);
export const history = (actor: K.Actor, limit?: number) => K.runHistory(actor, CODE, limit);
export const findings = (actor: K.Actor, st?: string) => K.findings(actor, CODE, st);
export const details = async (actor: K.Actor) => {
  K.mustSeeTests(actor);
  return { code: CODE, checks: CHECKS.map((c) => c.name), black: true, needs: NEEDS };
};
export const NEEDS =
  "a browser (Playwright) and the running frontend; run FRONTEND_URL=... node scripts/tst/browser-suite.mjs mobile";
