import {
  appendFileSync,
  cpSync,
  existsSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { defineService } from "../../core/service";
import { diffExports, readBackup, restoreInto } from "../../core/backup-restore";
import {
  expect,
  expectEq,
  expectRefused,
  runProbe,
  type Profile,
  type ProbeReport,
} from "../../core/probe";
import { A, ACTORS, createScratch, type Scratch } from "../../runtime/scratch";
import { C } from "../../runtime/collections";
import type { Notifier } from "../../runtime/types";

const blobFile = (dir: string, key: string) =>
  join(dir, "blobs", key.slice(0, 2), key.slice(2, 4), `${key}.pbl`);
/**
 * Failure recovery test. Rather than describe what should happen after a failure, this causes the failures on a throw-away durable
 * instance (real journal file, real encrypted blob files) and checks what the subsystem does:
 *  1. a crash in the middle of a write (torn last journal line): the instance starts, keeps every complete record, drops only the torn tail;
 *  2. damage in the middle of the journal: the instance REFUSES to start (never guesses), and the data is recovered from the encrypted
 *     backup into a clean instance, with files, counters and audit chain intact; a restore into a non-empty target and a tampered backup are refused;
 *  3. a stored evidence file altered on disk is detected, reported, and left out of an export instead of being packed as if it were good;
 *  4. a worker that dies holding a job: the lease expires, another worker finishes the job exactly once; a permanent failure goes to the dead-letter list;
 *  5. a scheduler that was down for hours: one catch-up for 'fire once' entries and none for 'skip' entries, never a flood and never a duplicate;
 *  6. a notification service that is down: messages are retried with back-off, delivered exactly once when it returns, and never twice.
 */
export default defineService<{ profile?: Profile }, ProbeReport>(
  {
    code: "POE-OPS-022",
    name: "Test failure recovery",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (i, ctx) =>
    runProbe(
      ctx,
      {
        code: "POE-OPS-022",
        title: "Failure recovery",
        profile: i.profile,
        scratch: { durable: true, demo: true },
      },
      async (p, s) => {
        let sc = s as Scratch;
        const dir = sc.dir!;
        const journal = join(dir, "db", "journal.log");
        const learner = A("L1", "student");
        const snapshot = () => JSON.stringify(sc.rt.store.export());
        let backupName = "";
        let before = "";
        let counterBefore = 0;
        // taking the backup itself writes a run record and an event, which by definition are not inside that backup
        const strip = (e: any) => {
          const o = { ...e };
          delete o["backup.runs"];
          if (o["bus.events"])
            o["bus.events"] = Object.fromEntries(
              Object.entries(o["bus.events"]).filter(
                ([, v]: any) => !String(v.doc?.type).startsWith("backup."),
              ),
            );
          return o;
        };
        const same = (a: string, b: string) => diffExports(JSON.parse(a), JSON.parse(b));
        await p.check(
          "set-up: submit the demo portfolio, record decisions, take and verify an encrypted backup",
          async () => {
            await sc.call("POE-CORE-010", { portfolioId: "P1", to: "submitted" }, learner);
            await sc.settle();
            for (const c of ["C1", "C2"])
              await sc.call(
                "POE-AUD-008",
                {
                  op: "record",
                  portfolioId: "P1",
                  criterionId: c,
                  outcome: "competent",
                  rationale: "Observed and evidenced adequately",
                },
                ACTORS.assessor,
              );
            const b = await sc.call<any>("POE-AUTO-009", { verify: true });
            expect(b.verified === true, "backup was not verified");
            backupName = b.file;
            counterBefore = sc.rt.store.counters()["evidence.seq"] ?? 0;
            before = snapshot();
            p.measure("documentsAtBackup", b.manifest.totalDocs);
          },
        );
        await p.check(
          "crash mid-write: a torn last journal line is dropped, every complete record survives, writing resumes",
          async () => {
            sc.app.close();
            appendFileSync(
              journal,
              'deadbeef\t[{"op":"put","col":"poe.portfolio","id":"P-torn","v":1,"doc":{"id":"P-t',
            );
            sc = await sc.reopen();
            const rec = (sc.app.store as any).recovery;
            expect(rec.tornTailBytesDropped > 0, "recovery did not notice the torn line");
            expectEq(
              same(snapshot(), before),
              [],
              "records that differ after recovery versus before the crash",
            );
            expect(
              sc.rt.store.get(C.portfolio, "P-torn") === null,
              "the half-written record appeared",
            );
            sc.rt.store.put("qa.drill", "after-crash", { ok: true });
            sc = await sc.reopen();
            expectEq(
              sc.rt.store.get("qa.drill", "after-crash"),
              { ok: true },
              "a write made after recovery",
            );
            expectEq(
              (sc.app.store as any).recovery.tornTailBytesDropped,
              0,
              "torn bytes on the second start (the file was repaired)",
            );
            sc.rt.store.delete("qa.drill", "after-crash");
            before = snapshot();
            p.measure("tornBytesDropped", rec.tornTailBytesDropped);
            p.measure("recordsReplayed", rec.recordsReplayed);
          },
        );
        const rebuild = async () => {
          try {
            sc.close();
          } catch {
            /* already closed */
          }
          sc = await createScratch({ durable: true, demo: true });
        };
        await p.check(
          "damage inside the journal: the instance refuses to start, then the backup restores a clean instance with files, counters and audit chain",
          async () => {
            sc.app.close();
            const lines = readFileSync(journal, "utf8").split("\n");
            expect(lines.length > 4, "journal too short to damage in the middle");
            const k = Math.floor(lines.length / 2);
            lines[k] = lines[k].replace(/.$/, (c) => (c === "x" ? "y" : "x")).replace("\t", "\t");
            lines[k] =
              lines[k].slice(0, 12) + (lines[k][12] === "Q" ? "R" : "Q") + lines[k].slice(13);
            writeFileSync(journal, lines.join("\n"));
            let refused: any = null;
            try {
              await sc.reopen();
            } catch (e) {
              refused = e;
            }
            expect(
              !!refused && refused.code === "JOURNAL_CORRUPT",
              `expected the start to be refused with JOURNAL_CORRUPT, got ${refused?.code ?? "a normal start"}`,
            );
            const fresh = await createScratch({ durable: true, demo: false });
            try {
              cpSync(join(dir, "blobs"), join(fresh.dir!, "blobs"), { recursive: true });
              const raw = readFileSync(join(dir, "backups", backupName));
              const parsed = readBackup(raw, fresh.rt.keys.derive("backup"));
              expectEq(parsed.problems, [], "backup verification problems");
              const out = restoreInto(fresh.rt.store, parsed);
              p.measure("restoredDocuments", out.documents);
              p.measure("restoredCollections", out.collections);
              const skip = [
                "queue.jobs",
                "queue.keys",
                "identity.sessions",
                "health.history",
                "notify.sent",
              ];
              const diff = diffExports(strip(JSON.parse(before)), strip(fresh.rt.store.export()), [
                ...skip,
                "sched.entries",
                "auto.rules",
                "bus.cursors",
              ]);
              expectEq(diff, [], "records that differ after the restore");
              const v = await fresh.call<any>("POE-STO-020", { deep: true });
              expect(
                v.ok === true,
                `reference verification failed: ${JSON.stringify(v.checks.filter((c: any) => !c.ok))}`,
              );
              expect(
                fresh.rt.store.nextSeq("evidence.seq") > counterBefore,
                "the evidence counter went backwards, ids would be reused",
              );
              const au = await fresh.call<any>("POE-AUD-018", { op: "verify" });
              expect(
                (au.ok ?? au.valid) !== false && !au.problems?.length,
                `audit chain after restore: ${JSON.stringify(au).slice(0, 160)}`,
              );
              await expectRefused(
                () => restoreInto(fresh.rt.store, parsed),
                "restore into a non-empty target",
                { code: "RESTORE_TARGET_NOT_EMPTY" },
              );
              const bad = Buffer.from(raw);
              bad[bad.length - 5] ^= 0xff;
              await expectRefused(
                () => readBackup(bad, fresh.rt.keys.derive("backup")),
                "a tampered backup",
                { code: "BACKUP_UNREADABLE" },
              );
            } finally {
              fresh.close();
              await rebuild();
            }
          },
        );
        await p.check(
          "an evidence file altered on disk is detected, reported and left out of the export",
          async () => {
            const ev = sc.rt.store.get<any>(C.evidence, "E1");
            const f = blobFile(sc.dir!, ev.fileKey);
            expect(existsSync(f), "blob file not found at the expected path");
            const raw = readFileSync(f);
            raw[Math.floor(raw.length / 2)] ^= 0x55;
            writeFileSync(f, raw);
            const v = await sc.rt.blobs.verify(ev.fileKey);
            expect(v.ok === false, "altered file still verified");
            const deep = await sc.call<any>("POE-STO-020", { deep: true });
            expect(
              deep.ok === false && deep.checks.some((c: any) => /integrity/.test(c.name) && !c.ok),
              "deep reference check did not flag the altered file",
            );
            const pk = await sc.call<any>("POE-OPS-005", { op: "package", portfolioId: "P1" });
            expect(
              pk.skipped.some((x: any) => x.evidenceId === "E1" && /integrity/.test(x.why)),
              "export did not report the altered file as skipped",
            );
            expectEq(pk.files, 0, "files packed from a portfolio whose only file is altered");
            await expectRefused(() => sc.rt.blobs.readAll(ev.fileKey), "reading an altered file");
            writeFileSync(
              f,
              (() => {
                raw[Math.floor(raw.length / 2)] ^= 0x55;
                return raw;
              })(),
            );
            expect(
              (await sc.rt.blobs.verify(ev.fileKey)).ok === true,
              "the file did not verify after the original byte was put back (the check is not a false alarm)",
            );
          },
        );
        await p.check(
          "a worker that dies holding a job: the lease expires and a second worker finishes it once; permanent failures are dead-lettered",
          async () => {
            const q = sc.rt.queue;
            const j = q.enqueue({
              type: "service:POE-OPS-016",
              input: { probe: "live" },
              key: "drill-lease",
            });
            const c1 = q.claim("worker-1", undefined, 1000);
            expectEq(c1?.id, j.id, "job claimed by the first worker");
            expectEq(q.claim("worker-2"), null, "second claim while the lease is held");
            sc.tick(5000);
            expectEq(q.reapExpired(), 1, "leases reaped after expiry");
            const w = await sc.app.worker.drain();
            expect(w.processed >= 1, "no worker picked the job up");
            const done = q.get(j.id)!;
            expectEq(done.status, "done", "job status after recovery");
            expectEq(done.attempts, 2, "attempts (one lost, one completed)");
            const dup = q.enqueue({
              type: "service:POE-OPS-016",
              input: { probe: "live" },
              key: "drill-lease",
            });
            expectEq(dup.id, j.id, "enqueue with the same key returns the same job");
            const bad = q.enqueue({ type: "service:POE-NO-SUCH-001", input: {}, key: "drill-bad" });
            await sc.app.worker.drain();
            expectEq(q.get(bad.id)!.status, "dead", "permanently failing job");
            expect(
              sc.rt.bus
                .since(0, 100000)
                .some((e) => e.type === "job.dead" && e.data?.jobId === bad.id),
              "no job.dead event was published",
            );
            const t = q.enqueue({
              type: "service:POE-OPS-016",
              input: { probe: "live" },
              key: "drill-transient",
              maxAttempts: 3,
            });
            for (let n = 0; n < 3; n++) {
              sc.tick(2 * 3600_000);
              const c = q.claim("w", undefined, 1000);
              expect(!!c, `attempt ${n + 1} could not be claimed`);
              q.fail(c!.id, { message: "connection reset", transient: true });
            }
            expectEq(
              q.get(t.id)!.status,
              "dead",
              "transient failure after the attempts are used up",
            );
          },
        );
        await p.check(
          "a scheduler that was down for 3 hours: one catch-up for fire-once, none for skip, and no duplicate on a second tick",
          async () => {
            const sch = sc.app.scheduler;
            sch.register({
              id: "drill-once",
              description: "drill",
              cron: "*/5 * * * *",
              service: "POE-OPS-016",
              input: { probe: "live" },
              enabled: true,
              misfire: "fire_once",
            });
            sch.register({
              id: "drill-skip",
              description: "drill",
              cron: "*/5 * * * *",
              service: "POE-OPS-016",
              input: { probe: "live" },
              enabled: true,
              misfire: "skip",
            });
            sc.tick(3 * 3600_000);
            const t1 = sch.tick();
            const once = t1.fired.filter((f) => f.id === "drill-once");
            expectEq(once.length, 1, "catch-up runs for the 'fire once' entry");
            expectEq(
              t1.fired.filter((f) => f.id === "drill-skip").length,
              0,
              "runs for the 'skip' entry",
            );
            const missed = t1.skipped.find((x) => x.id === "drill-skip")?.missed ?? 0;
            expect(
              missed >= 30,
              `expected the report to count the ~36 missed slots, got ${missed}`,
            );
            expectEq(
              sch.tick().fired.filter((f) => f.id.startsWith("drill-")).length,
              0,
              "runs fired by a second tick at the same instant",
            );
            p.measure("missedSlotsReported", missed);
          },
        );
        await p.check(
          "notification service down: retried with back-off, delivered exactly once on return, never twice",
          async () => {
            const sent: string[] = [];
            let down = true;
            const flaky: Notifier = {
              async send(m) {
                if (down) throw new Error("smtp unavailable");
                sent.push(m.dedupeKey);
                return { ref: `ref-${sent.length}` };
              },
            };
            const n = await createScratch({ demo: true, notifier: flaky });
            try {
              await n.call("POE-CORE-010", { portfolioId: "P1", to: "submitted" }, learner);
              await n.settle();
              const out = () =>
                n.rt.store
                  .list<any>(C.outbox)
                  .map((x) => x.doc)
                  .filter((d) => d.template === "review.assigned");
              expectEq(out().length, 1, "review notifications queued");
              const d1 = await n.call<any>("POE-AUTO-021", {});
              expectEq(d1.sent, 0, "sent while the service is down");
              expectEq(out()[0].attempts, 1, "attempts after the first failure");
              expectEq(out()[0].status, "pending", "status after a retryable failure");
              const d1b = await n.call<any>("POE-AUTO-021", {});
              expectEq(
                d1b.sent + d1b.failed,
                0,
                "an immediate second dispatch must wait for the back-off",
              );
              n.tick(2 * 3600_000);
              const d2 = await n.call<any>("POE-AUTO-021", {});
              expectEq(d2.sent, 0, "sent while still down");
              expectEq(out()[0].attempts, 2, "attempts after the second failure");
              down = false;
              n.tick(2 * 3600_000);
              const d3 = await n.call<any>("POE-AUTO-021", {});
              expectEq(d3.sent, 1, "delivered after recovery");
              const d4 = await n.call<any>("POE-AUTO-021", {});
              expectEq(d4.sent, 0, "sent again on the next dispatch");
              expectEq(sent.length, 1, "messages that reached the provider");
              expectEq(out()[0].status, "sent", "final outbox status");
            } finally {
              n.close();
            }
          },
        );
        await p.check(
          "process restart with work in flight: a queued job survives, and its idempotency key still points at the same job",
          async () => {
            const j = sc.rt.queue.enqueue({
              type: "service:POE-OPS-016",
              input: { probe: "live" },
              key: "drill-restart",
            });
            sc = await sc.reopen();
            const again = sc.rt.queue.enqueue({
              type: "service:POE-OPS-016",
              input: { probe: "live" },
              key: "drill-restart",
            });
            expectEq(again.id, j.id, "job id after a restart");
            expectEq(
              readdirSync(sc.dir!).includes("LOCK"),
              false,
              "stale lock file in the data directory (a fresh start would be blocked)",
            );
          },
        );
        p.note(
          "All failures are caused on a throw-away instance by changing real files and clocks; none of it touches live data.",
        );
      },
    ),
);
