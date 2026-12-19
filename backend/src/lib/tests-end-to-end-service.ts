// A46 TST004 — end-to-end tests: user journeys across the API (sign in, courses, exam attempt, AI draft approval, proctoring) described as data, checked against the route map, and run against a test server by scripts/tst/run-journeys.mjs; the recorded run is what the pack reports. Needs a running test server with a throwaway database to execute.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import {
  journeyProblems,
  routeSet,
  substitute,
  journeyVerdict,
  type Journey,
} from "./a46-tst-rules.js";
import { readRel } from "./a45-tst-kit.js";
const CODE = "TST004";
export const CHECKS: Check[] = [
  {
    name: "journeys file is present and valid JSON",
    run: () => {
      const s = readRel("e2e/journeys.json");
      if (!s) return "e2e/journeys.json is missing";
      try {
        return Array.isArray(JSON.parse(s)) ? null : "not a list";
      } catch {
        return "not valid JSON";
      }
    },
  },
  {
    name: "journeys are well formed",
    run: () => {
      const s = readRel("e2e/journeys.json");
      if (!s) return "missing";
      const p = (JSON.parse(s) as Journey[]).flatMap((j) => journeyProblems(j));
      return p.length ? p.slice(0, 3).join(" ") : null;
    },
  },
  {
    name: "variables are substituted",
    run: () => eq(substitute("/a/{id}/b", { id: "7" }), "/a/7/b", "substitute"),
  },
  {
    name: "a failed step fails the journey",
    run: () =>
      eq(
        journeyVerdict([
          { ok: true, status: 200, ms: 5 },
          { ok: false, status: 500, ms: 5 },
        ]).failedAt,
        1,
        "failedAt",
      ),
  },
  {
    name: "route map parsing",
    run: () => expect(routeSet(["GET /api/x/{id}"]).has("GET /api/x/:id"), "route not normalised"),
  },
];
/** TST004 — end-to-end tests: user journeys across the API (sign in, courses, exam attempt, AI draft approval, proctoring) described as data, checked against the route map, and run against a test server by scripts/tst/run-journeys.mjs; the recorded run is what the pack reports. Needs a running test server with a throwaway database to execute. Where the pack stands: test file, test count, roles exercised, last recorded run. */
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
  "a running test server and throwaway database (BASE_URL, TOKENS) to run scripts/tst/run-journeys.mjs";
/** Checks every journey step against the generated route map (docs/ROUTE_MAP.md lines are given by the caller). */
export function journeysAgainstRoutes(routeLines: string[]) {
  K.mustSeeTests({ id: "", role: "SUPER_ADMIN" });
  const s = K.readRel("e2e/journeys.json");
  if (!s) return { problems: ["e2e/journeys.json is missing"] };
  const known = routeSet(routeLines);
  return { problems: (JSON.parse(s) as Journey[]).flatMap((j) => journeyProblems(j, known)) };
}
