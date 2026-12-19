// A45 TST007 — role-permission matrix: reads every route guard in the source and reports who can reach what.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import {
  roleMatrixFromSource,
  roleCounts,
  matrixFindings,
  unknownRoles,
  guardCoverage,
} from "./a45-tst-rules.js";
import { opsOf } from "./a44-dev-rules.js";
import { walkFiles, readRel } from "./a44-dev-fs.js";
const CODE = "TST007";
export const CHECKS: Check[] = [
  {
    name: "route guards are readable",
    run: () =>
      expect(
        roleMatrixFromSource(walkFiles("src/routes", [".ts"])).length > 0,
        "No guarded routes were found; the route source is not deployed here.",
      ),
  },
  {
    name: "no unknown roles in guards",
    run: () => {
      const u = unknownRoles(roleMatrixFromSource(walkFiles("src/routes", [".ts"])));
      return u.length ? `Unknown roles: ${u.join(", ")}` : null;
    },
  },
  {
    name: "no learner on a sensitive route",
    run: () => {
      const f = matrixFindings(roleMatrixFromSource(walkFiles("src/routes", [".ts"]))).filter(
        (x) => x.rule === "learner-on-sensitive",
      );
      return f.length ? `${f.length} route(s), first ${f[0].method} ${f[0].path}` : null;
    },
  },
];
/** TST007 — role-permission matrix: reads every route guard in the source and reports who can reach what. — where the pack stands: test file, test count, roles exercised, last recorded run. */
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
/** The matrix itself: every guarded route, the roles on it, and what looks wrong. */
export const matrix = async (actor: K.Actor) => {
  K.mustSeeTests(actor);
  const rows = roleMatrixFromSource(walkFiles("src/routes", [".ts"]));
  return {
    routes: rows.length,
    byRole: roleCounts(rows),
    findings: matrixFindings(rows).slice(0, 100),
  };
};
export const coverage = async (actor: K.Actor) => {
  K.mustSeeTests(actor);
  const raw = readRel("contracts/openapi.json");
  return raw ? guardCoverage(opsOf(JSON.parse(raw))) : null;
};
