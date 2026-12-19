// A46 TST026 — low-bandwidth tests: the first-load bundle (JS and CSS, gzipped) must stay under 350 KB, route chunks under 120 KB and images under 150 KB, and the first load must finish within 8 seconds on a fast 3G profile; scripts/tst/browser-suite.mjs lowbw measures real pages on a throttled connection. Needs a browser and a production build of the frontend for the measured part.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import { bundleProblems, transferSeconds, lowBandwidthVerdict } from "./a46-tst-rules.js";
const CODE = "TST026";
export const CHECKS: Check[] = [
  {
    name: "a lean bundle passes",
    run: () =>
      eq(
        bundleProblems([
          { name: "index-abc.js", gzipKb: 180, kind: "js" },
          { name: "app.css", gzipKb: 20, kind: "css" },
          { name: "Route-x.js", gzipKb: 40, kind: "js" },
        ]),
        [],
        "problems",
      ),
  },
  {
    name: "a heavy entry bundle fails",
    run: () =>
      expect(
        bundleProblems([{ name: "index-abc.js", gzipKb: 400, kind: "js" }]).length === 1,
        "heavy bundle passed",
      ),
  },
  {
    name: "a heavy route chunk fails",
    run: () =>
      expect(
        bundleProblems([{ name: "Admin-x.js", gzipKb: 300, kind: "js" }]).some((p) =>
          /route chunks/.test(p),
        ),
        "route chunk passed",
      ),
  },
  {
    name: "a big image fails",
    run: () =>
      expect(
        bundleProblems([{ name: "hero.png", gzipKb: 900, kind: "img" }]).length === 1,
        "image passed",
      ),
  },
  {
    name: "transfer time is size over speed",
    run: () => eq(transferSeconds(100, 800), 1, "seconds"),
  },
  {
    name: "350 KB is acceptable on fast 3G, not on slow 3G",
    run: () =>
      all(
        eq(lowBandwidthVerdict(350, "fast3g").pass, true, "fast"),
        eq(lowBandwidthVerdict(350, "slow3g").pass, false, "slow"),
      ),
  },
];
/** TST026 — low-bandwidth tests: the first-load bundle (JS and CSS, gzipped) must stay under 350 KB, route chunks under 120 KB and images under 150 KB, and the first load must finish within 8 seconds on a fast 3G profile; scripts/tst/browser-suite.mjs lowbw measures real pages on a throttled connection. Needs a browser and a production build of the frontend for the measured part. Where the pack stands: test file, test count, roles exercised, last recorded run. */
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
  "a production build of the frontend and a browser (Playwright); run FRONTEND_URL=... node scripts/tst/browser-suite.mjs lowbw";
