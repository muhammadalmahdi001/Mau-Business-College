// A46 TST023 — accessibility tests: the frontend source is scanned for missing alt text, unnamed icon buttons, clickable divs, unlabelled inputs, positive tab indexes and removed focus outlines, and colour contrast is calculated; scripts/tst/browser-suite.mjs a11y checks the rendered pages. Needs a browser and the running frontend for the rendered checks.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import { scanA11y, contrastRatio, contrastOk } from "./a46-tst-rules.js";
const CODE = "TST023";
export const CHECKS: Check[] = [
  {
    name: "img without alt is found",
    run: () =>
      eq(
        scanA11y("x.tsx", "<img src='a.png' />").map((i) => i.rule),
        ["img-alt"],
        "rules",
      ),
  },
  {
    name: "img with alt passes",
    run: () => eq(scanA11y("x.tsx", "<img src='a.png' alt='Logo' />"), [], "issues"),
  },
  {
    name: "icon-only button needs a name",
    run: () => eq(scanA11y("x.tsx", "<button onClick={f}><svg/></button>").length, 1, "count"),
  },
  {
    name: "named icon button passes",
    run: () =>
      eq(scanA11y("x.tsx", "<button aria-label='Close'><svg/></button>").length, 0, "count"),
  },
  {
    name: "clickable div is flagged",
    run: () => eq(scanA11y("x.tsx", "<div onClick={go}>x</div>")[0]?.rule, "click-div", "rule"),
  },
  {
    name: "positive tabindex is flagged",
    run: () => eq(scanA11y("x.tsx", "<a tabIndex={3}>x</a>")[0]?.rule, "tabindex-positive", "rule"),
  },
  {
    name: "contrast ratio of black on white is 21",
    run: () => eq(contrastRatio([0, 0, 0], [255, 255, 255]), 21, "ratio"),
  },
  {
    name: "light grey on white fails",
    run: () =>
      expect(!contrastOk(contrastRatio([170, 170, 170], [255, 255, 255])), "low contrast passed"),
  },
];
/** TST023 — accessibility tests: the frontend source is scanned for missing alt text, unnamed icon buttons, clickable divs, unlabelled inputs, positive tab indexes and removed focus outlines, and colour contrast is calculated; scripts/tst/browser-suite.mjs a11y checks the rendered pages. Needs a browser and the running frontend for the rendered checks. Where the pack stands: test file, test count, roles exercised, last recorded run. */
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
  "a browser (Playwright) and the running frontend; run FRONTEND_URL=... node scripts/tst/browser-suite.mjs a11y";
/** Scans frontend source text given by the caller (the route reads files); returns the issues by rule. */
export function scanSources(actor: K.Actor, files: { file: string; src: string }[]) {
  K.mustSeeTests(actor);
  const issues = files.flatMap((f) => scanA11y(f.file, f.src));
  const byRule: Record<string, number> = {};
  for (const i of issues) byRule[i.rule] = (byRule[i.rule] ?? 0) + 1;
  return { files: files.length, issues: issues.length, byRule, first: issues.slice(0, 50) };
}
