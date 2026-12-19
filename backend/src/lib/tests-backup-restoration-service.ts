// A46 TST022 — backup restoration tests: a dump of the database is restored into an empty scratch database and every table's row count is compared (scripts/tst/backup-restore.sh); the comparison and the backup-age rule are tested here. Needs PostgreSQL with pg_dump and pg_restore and a source database to run the drill.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import { compareRestore, backupAgeProblem } from "./a46-tst-rules.js";
const CODE = "TST022";
export const CHECKS: Check[] = [
  {
    name: "matching counts pass",
    run: () => eq(compareRestore({ a: 3, b: 0 }, { a: 3, b: 0 }).ok, true, "ok"),
  },
  {
    name: "a missing table is caught",
    run: () => eq(compareRestore({ a: 3, b: 1 }, { a: 3 }).missing, ["b"], "missing"),
  },
  {
    name: "a short table is caught",
    run: () =>
      eq(
        compareRestore({ a: 3 }, { a: 2 }).mismatched[0],
        { table: "a", source: 3, restored: 2 },
        "mismatch",
      ),
  },
  {
    name: "an old backup is reported",
    run: () =>
      expect(
        !!backupAgeProblem(new Date("2027-01-01T00:00:00Z"), new Date("2027-01-03T12:00:00Z")),
        "stale backup accepted",
      ),
  },
  {
    name: "a fresh backup passes",
    run: () =>
      eq(
        backupAgeProblem(new Date("2027-01-01T00:00:00Z"), new Date("2027-01-01T20:00:00Z")),
        null,
        "fresh",
      ),
  },
  {
    name: "no backup recorded is a problem",
    run: () => expect(!!backupAgeProblem(null, new Date()), "no backup accepted"),
  },
];
/** TST022 — backup restoration tests: a dump of the database is restored into an empty scratch database and every table's row count is compared (scripts/tst/backup-restore.sh); the comparison and the backup-age rule are tested here. Needs PostgreSQL with pg_dump and pg_restore and a source database to run the drill. Where the pack stands: test file, test count, roles exercised, last recorded run. */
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
  "PostgreSQL client tools (pg_dump, pg_restore) and a source database; run sh scripts/tst/backup-restore.sh SOURCE_DB";
