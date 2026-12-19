// A46 TST037 — disaster recovery tests: the written recovery plan must describe the recovery point and time objectives, backups, restore, off-server copies, contacts, practice drills and integration catch-up; a recorded drill is judged against the objectives (4 hours to recover, 24 hours of data at most). Needs a staging environment to carry out a real failover drill; the plan check and drill judgement run here.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import { drPlanProblems, drDrillProblem } from "./a46-tst-rules.js";
import { readRel } from "./a45-tst-kit.js";
const CODE = "TST037";
export const CHECKS: Check[] = [
  {
    name: "the operations runbook describes recovery",
    run: () => {
      const d = readRel("../docs/operations-runbook.md") ?? "";
      if (!d) return "runbook not deployed";
      const p = drPlanProblems(d);
      return p.length > 4 ? `The runbook is missing: ${p.slice(0, 3).join(" ")}` : null;
    },
  },
  {
    name: "a complete plan has no gaps",
    run: () =>
      eq(
        drPlanProblems(
          "RPO 24h, RTO 4h. Backup nightly. Restore with pg_restore. Copy off the server. Contacts: on-call. Drill once a term. Replay integration dead letters.",
        ),
        [],
        "problems",
      ),
  },
  {
    name: "an empty plan lists every gap",
    run: () => eq(drPlanProblems("nothing here").length, 8, "gaps"),
  },
  {
    name: "a drill inside objectives passes",
    run: () =>
      eq(
        drDrillProblem({
          startedAt: new Date("2027-01-01T08:00:00Z"),
          restoredAt: new Date("2027-01-01T10:00:00Z"),
          dataLossMinutes: 60,
        }),
        [],
        "problems",
      ),
  },
  {
    name: "a slow drill fails",
    run: () =>
      expect(
        drDrillProblem({
          startedAt: new Date("2027-01-01T08:00:00Z"),
          restoredAt: new Date("2027-01-01T14:00:00Z"),
          dataLossMinutes: 10,
        }).length === 1,
        "slow drill passed",
      ),
  },
  {
    name: "heavy data loss fails",
    run: () =>
      expect(
        drDrillProblem({
          startedAt: new Date("2027-01-01T08:00:00Z"),
          restoredAt: new Date("2027-01-01T09:00:00Z"),
          dataLossMinutes: 3000,
        }).length === 1,
        "data loss passed",
      ),
  },
];
/** TST037 — disaster recovery tests: the written recovery plan must describe the recovery point and time objectives, backups, restore, off-server copies, contacts, practice drills and integration catch-up; a recorded drill is judged against the objectives (4 hours to recover, 24 hours of data at most). Needs a staging environment to carry out a real failover drill; the plan check and drill judgement run here. Where the pack stands: test file, test count, roles exercised, last recorded run. */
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
  "a staging environment to fail over to; the drill itself is carried out by people and recorded";
export const judgeDrill = (
  actor: K.Actor,
  d: { startedAt: Date; restoredAt: Date; dataLossMinutes: number },
) => {
  K.mustSeeTests(actor);
  const p = drDrillProblem(d);
  return { pass: !p.length, problems: p };
};
