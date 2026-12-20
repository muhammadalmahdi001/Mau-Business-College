import { existsSync } from "node:fs";
import { join } from "node:path";
import { defineService } from "../../core/service";
import { expect, expectEq, runProbe, type ProbeReport } from "../../core/probe";
import { findPgBin, startTempPg, type TempPg } from "../../core/pgtemp";
import { pkgRoot } from "../../core/pkgfiles";
import { ACTORS, createScratch, verifyDemo } from "../../runtime/scratch";

/**
 * Test of rollback and recovery procedures. Two things are run, not described:
 *  1. the database migration, on a throw-away PostgreSQL server: up, then down, then up again; the host's own tables must be untouched
 *     by every step; a second `up` over an existing schema must fail and leave nothing half-applied; the down script must remove the
 *     poe schema and nothing else (its own header warns that it destroys PoE data, so the test also proves a backup is what saves it);
 *  2. the data-level recovery: after a destructive mistake in a durable instance the encrypted backup brings every record back, and the
 *     restore check (POE-STO-019) names a missing or corrupted file rather than passing it.
 * Without PostgreSQL binaries step 1 is reported as skipped (never as passed) and the rest still runs.
 */
export default defineService<Record<string, never>, ProbeReport>(
  {
    code: "POE-TST-020",
    name: "Test rollback and recovery procedures",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (_i, ctx) =>
    runProbe(
      ctx,
      {
        code: "POE-TST-020",
        title: "Rollback and recovery",
        profile: "smoke",
        scratch: { durable: true, demo: true },
      },
      async (p, s) => {
        const root = pkgRoot() ?? "";
        const up = join(root, "db", "migrations", "001_poe_core.up.sql");
        const down = join(root, "db", "migrations", "001_poe_core.down.sql");
        let pg: TempPg | null = null;
        if (!root || !existsSync(up))
          p.skip(
            "migration up / down / up on PostgreSQL",
            "the migration files are not next to the running code (run from the delivered package)",
          );
        else if (!findPgBin())
          p.skip(
            "migration up / down / up on PostgreSQL",
            "no PostgreSQL server binaries on this machine (set POE_PG_BIN)",
          );
        else
          try {
            pg = startTempPg();
            const q = (sql: string) => {
              const r = pg!.psql(sql);
              if (!r.ok) throw new Error(r.err.slice(0, 300));
              return r.out;
            };
            const tables = () =>
              Number(q("select count(*) from information_schema.tables where table_schema='poe'"));
            const host = () =>
              q("select count(*) || '/' || coalesce(sum(id),0) from public.host_students");
            await p.check(
              "the migration applies to a database that already holds the host's tables and leaves them unchanged",
              async () => {
                q("create table public.host_students(id int primary key, name text)");
                q("insert into public.host_students values (1,'Amina'),(2,'Brian')");
                const h0 = host();
                const r = pg!.psql("", { file: up });
                expect(r.ok, `up failed: ${r.err.slice(0, 300)}`);
                const n = tables();
                expect(n >= 10, `only ${n} tables created`);
                expectEq(host(), h0, "host data after up");
                p.measure("poeTables", n);
                expectEq(
                  q("select count(*) from information_schema.tables where table_schema='public'"),
                  "1",
                  "tables in the host schema (the migration must touch none)",
                );
              },
            );
            await p.check(
              "the schema enforces what the application relies on: states, uniqueness and required fields",
              async () => {
                const bad = pg!.psql(
                  "insert into poe.portfolio(id,learner_id,registration_no,programme_id,qualification_id,curriculum_version,state) values ('X','L','R','P','Q','1','not_a_state')",
                );
                expect(
                  !bad.ok && /check constraint/i.test(bad.err),
                  `an invalid state was accepted: ${bad.err.slice(0, 150)}`,
                );
                const ok = pg!.psql(
                  "insert into poe.portfolio(id,learner_id,registration_no,programme_id,qualification_id,curriculum_version) values ('P1','L1','R-1','PRG1','Q1','1')",
                );
                expect(ok.ok, `a valid portfolio was refused: ${ok.err.slice(0, 200)}`);
                const dup = pg!.psql(
                  "insert into poe.portfolio(id,learner_id,registration_no,programme_id,qualification_id,curriculum_version) values ('P1','L1','R-1','PRG1','Q1','1')",
                );
                expect(!dup.ok && /duplicate key/i.test(dup.err), "a duplicate id was accepted");
              },
            );
            await p.check(
              "applying the migration a second time fails as a whole and changes nothing",
              async () => {
                const n0 = tables();
                const r = pg!.psql("", { file: up });
                expect(!r.ok, "a second up silently succeeded");
                expectEq(tables(), n0, "tables after the failed second up");
                expectEq(
                  q("select count(*) from poe.portfolio"),
                  "1",
                  "rows after the failed second up",
                );
              },
            );
            await p.check(
              "the down script removes the poe schema and nothing else; the host's data is untouched",
              async () => {
                const h0 = host();
                const r = pg!.psql("", { file: down });
                expect(r.ok, `down failed: ${r.err.slice(0, 300)}`);
                expectEq(
                  q("select count(*) from information_schema.schemata where schema_name='poe'"),
                  "0",
                  "poe schema after down",
                );
                expectEq(host(), h0, "host data after down");
                const again = pg!.psql("", { file: down });
                expect(again.ok, `down is not repeatable: ${again.err.slice(0, 200)}`);
              },
            );
            await p.check(
              "after the rollback the migration applies cleanly again, to an empty schema",
              async () => {
                const r = pg!.psql("", { file: up });
                expect(r.ok, `up after down failed: ${r.err.slice(0, 300)}`);
                expectEq(q("select count(*) from poe.portfolio"), "0", "rows after re-applying");
              },
            );
          } catch (e: any) {
            p.skip(
              "migration up / down / up on PostgreSQL",
              `could not start a temporary PostgreSQL server here: ${String(e.message).slice(0, 160)}`,
            );
          } finally {
            pg?.stop();
          }
        const sc = s!;
        await p.check(
          "data recovery: after a destructive mistake the backup restores every record, and the restore check names a missing or altered file",
          async () => {
            const { readBackup, restoreInto, diffExports, BOOT_COLLECTIONS } = await import(
              "../../core/backup-restore"
            );
            const { cpSync, readFileSync, writeFileSync } = await import("node:fs");
            await verifyDemo(sc);
            await sc.settle();
            const b = await sc.call<any>("POE-AUTO-009", { verify: true }, ACTORS.admin);
            expect(b.verified === true, "backup not verified");
            const ignore = [
              ...BOOT_COLLECTIONS,
              "queue.jobs",
              "queue.keys",
              "identity.sessions",
              "health.history",
              "notify.sent",
              "backup.runs",
              "bus.events",
              "audit.chain",
            ];
            const before = JSON.parse(JSON.stringify(sc.rt.store.export()));
            const inv = sc.rt.store
              .list<any>("poe.evidence")
              .map((e) => ({ evidenceId: e.id, versionNo: e.doc.version, sha256: e.doc.sha256 }));
            for (const d of sc.rt.store.list<any>("poe.decision"))
              sc.rt.store.delete("poe.decision", d.id);
            sc.rt.store.delete("poe.portfolio", "P1");
            /* the mistake */ expectEq(
              sc.rt.store.count("poe.portfolio"),
              0,
              "portfolios after the mistake",
            );
            const fresh = await createScratch({ durable: true, demo: false });
            try {
              cpSync(join(sc.dir!, "blobs"), join(fresh.dir!, "blobs"), { recursive: true });
              restoreInto(
                fresh.rt.store,
                readBackup(
                  readFileSync(join(sc.dir!, "backups", b.file)),
                  fresh.rt.keys.derive("backup"),
                ),
              );
              const after = JSON.parse(JSON.stringify(fresh.rt.store.export()));
              expectEq(
                diffExports(before, after, ignore),
                [],
                "records that differ after recovery",
              );
              const ok = await fresh.call<any>(
                "POE-STO-019",
                {
                  before: inv,
                  after: fresh.rt.store.list<any>("poe.evidence").map((e) => ({
                    evidenceId: e.id,
                    versionNo: e.doc.version,
                    sha256: e.doc.sha256,
                  })),
                  referencedIds: inv.map((x) => x.evidenceId),
                },
                ACTORS.admin,
              );
              expect(
                ok.ok === true,
                `restore check on a good restore: ${JSON.stringify(ok).slice(0, 200)}`,
              );
              const bad = await fresh.call<any>(
                "POE-STO-019",
                {
                  before: inv,
                  after: inv.map((x, k) => (k === 0 ? { ...x, sha256: null } : x)),
                  referencedIds: inv.map((x) => x.evidenceId),
                },
                ACTORS.admin,
              );
              expect(
                bad.ok === false && bad.missing.length === 1,
                "a missing file passed the restore check",
              );
              const alt = await fresh.call<any>(
                "POE-STO-019",
                {
                  before: inv,
                  after: inv.map((x) => ({ ...x, sha256: "f".repeat(64) })),
                  referencedIds: inv.map((x) => x.evidenceId),
                },
                ACTORS.admin,
              );
              expect(
                alt.ok === false && alt.corrupted.length === inv.length,
                "an altered file passed the restore check",
              );
            } finally {
              fresh.close();
              void writeFileSync;
            }
          },
        );
      },
    ),
);
