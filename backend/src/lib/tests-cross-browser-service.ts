// A46 TST025 — cross-browser tests: every key page must load without errors in Chromium, Firefox and WebKit (scripts/tst/browser-suite.mjs cross); the coverage matrix of browser by page is tracked from recorded results. Needs the three browsers installed and the running frontend.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import { matrixCoverage, BROWSERS, PAGES } from "./a46-tst-rules.js";
const CODE = "TST025";
export const CHECKS: Check[] = [
  {
    name: "three browsers are in the matrix",
    run: () =>
      eq(
        BROWSERS.map((b) => b.name),
        ["chromium", "firefox", "webkit"],
        "browsers",
      ),
  },
  {
    name: "key pages are in the matrix",
    run: () =>
      expect(
        ["/login", "/student", "/trainer", "/admin"].every((p) =>
          (PAGES as readonly string[]).includes(p),
        ),
        "page missing",
      ),
  },
  { name: "an empty run covers nothing", run: () => eq(matrixCoverage([]).done, 0, "done") },
  {
    name: "a full run covers everything",
    run: () => {
      const done = BROWSERS.flatMap((b) => PAGES.map((p) => ({ browser: b.name, page: p })));
      return eq(matrixCoverage(done).missing, [], "missing");
    },
  },
  {
    name: "missing combinations are listed",
    run: () =>
      expect(
        matrixCoverage([{ browser: "chromium", page: "/" }]).missing.includes("webkit|/|"),
        "gap not listed",
      ),
  },
];
/** TST025 — cross-browser tests: every key page must load without errors in Chromium, Firefox and WebKit (scripts/tst/browser-suite.mjs cross); the coverage matrix of browser by page is tracked from recorded results. Needs the three browsers installed and the running frontend. Where the pack stands: test file, test count, roles exercised, last recorded run. */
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
  "Chromium, Firefox and WebKit via Playwright and the running frontend; run FRONTEND_URL=... node scripts/tst/browser-suite.mjs cross";
