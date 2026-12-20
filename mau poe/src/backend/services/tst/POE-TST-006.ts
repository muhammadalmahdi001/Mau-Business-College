import { defineService } from "../../core/service";
import { diffExports } from "../../core/backup-restore";
import { expect, expectEq, expectRefused, runProbe, type ProbeReport } from "../../core/probe";
import { A, ACTORS, makeNoisePng, submitDemo, type Scratch } from "../../runtime/scratch";
import { C } from "../../runtime/collections";
import type { JournalStore } from "../../runtime/store";

/**
 * Integration test of portfolio persistence. Builds a real portfolio through the services on an instance with a real data directory,
 * stops the instance, starts a new one on the same files and checks that nothing was lost or changed: documents and their version
 * numbers, id counters (no id is ever reissued), the encrypted evidence file, the decision hash chain and the audit chain. It repeats
 * the restart after the journal has been compacted into a snapshot, and proves that a transaction that fails part-way leaves nothing behind.
 */
export default defineService<Record<string, never>, ProbeReport>(
  {
    code: "POE-TST-006",
    name: "Integration-test portfolio persistence",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (_i, ctx) =>
    runProbe(
      ctx,
      {
        code: "POE-TST-006",
        title: "Portfolio persistence",
        profile: "smoke",
        scratch: { durable: true, demo: true },
      },
      async (p, s) => {
        let sc = s as Scratch;
        const learner = A("L1", "student");
        const snap = () => JSON.parse(JSON.stringify(sc.rt.store.export()));
        let before: any;
        let counters: Record<string, number> = {};
        let evId = "";
        let fileKey = "";
        let decisionIds: string[] = [];
        await p.check(
          "build: a second evidence file, a submission, an assessor assignment and two decisions",
          async () => {
            const r = await sc.call<any>(
              "POE-EVID-001",
              {
                portfolioId: "P1",
                title: "Second bench photo",
                filename: "b2.png",
                mime: "image/png",
                bytes: await makeNoisePng(640, 480, 5, 8),
                altText: "Learner marking out a plank on a workbench",
                collectedAt: sc.clock.now.toISOString(),
              },
              learner,
            );
            expect(!!r.evidenceId, "upload refused");
            evId = r.evidenceId;
            fileKey = sc.rt.store.get<any>(C.evidence, evId).fileKey;
            await submitDemo(sc);
            for (const c of ["C1", "C2"])
              decisionIds.push(
                (
                  await sc.call<any>(
                    "POE-AUD-008",
                    {
                      op: "record",
                      portfolioId: "P1",
                      criterionId: c,
                      outcome: "competent",
                      rationale: "Observed and evidenced adequately",
                    },
                    ACTORS.assessor,
                  )
                ).decision.id,
              );
            before = snap();
            counters = sc.rt.store.counters();
            expect(
              sc.rt.store.count(C.decision) === 2 && sc.rt.store.count(C.review) === 1,
              "expected 2 decisions and 1 review before the restart",
            );
          },
        );
        const same = async (what: string) => {
          expectEq(diffExports(before, snap()), [], `records that differ ${what}`);
          expectEq(sc.rt.store.counters(), counters, `id counters ${what}`);
          for (const col of Object.keys(before))
            if (!["sched.entries", "auto.rules", "bus.cursors"].includes(col))
              for (const [id, e] of Object.entries<any>(before[col]))
                expect(
                  sc.rt.store.version(col, id) === e.version,
                  `${col}/${id} version is ${sc.rt.store.version(col, id)} after a restart, was ${e.version}`,
                );
        };
        await p.check(
          "restart from the journal: every record, version and counter is identical",
          async () => {
            sc = await sc.reopen();
            await same("after a restart");
            p.measure(
              "journalRecordsReplayed",
              (sc.app.store as JournalStore).recovery.recordsReplayed,
            );
          },
        );
        await p.check(
          "the evidence file, decision hash chain and audit chain are intact after the restart",
          async () => {
            const back = await sc.rt.blobs.readAll(fileKey);
            expectEq((await sc.rt.blobs.verify(fileKey)).ok, true, "stored file integrity");
            expect(back.length > 1000, "stored file is empty");
            const insp = await sc.call<any>(
              "POE-ADM-025",
              { op: "inspect", decisionId: decisionIds[1] },
              ACTORS.admin,
            );
            expect(insp.hashLinksIntact === true, "decision hash link");
            const au = await sc.call<any>("POE-AUD-018", { op: "verify" }, ACTORS.admin);
            expect(
              (au.ok ?? au.valid) !== false && !au.problems?.length,
              `audit chain: ${JSON.stringify(au).slice(0, 160)}`,
            );
            const ref = await sc.call<any>("POE-STO-020", { deep: true });
            expect(
              ref.ok === true,
              `references: ${JSON.stringify(ref.checks.filter((c: any) => !c.ok))}`,
            );
          },
        );
        await p.check(
          "after a restart no id is reissued and stale writers are still refused",
          async () => {
            const d = await sc.call<any>(
              "POE-AUD-008",
              {
                op: "record",
                portfolioId: "P1",
                criterionId: "C3",
                outcome: "not_yet_competent",
                rationale: "Second observation needed after restart",
              },
              ACTORS.assessor,
            );
            expect(
              !decisionIds.includes(d.decision.id),
              `decision id ${d.decision.id} was reissued after a restart`,
            );
            decisionIds.push(d.decision.id);
            await expectRefused(
              () =>
                sc.call<any>(
                  "POE-EVID-001",
                  {
                    portfolioId: "P1",
                    title: "Late photo",
                    filename: "b3.png",
                    mime: "image/png",
                    bytes: new Uint8Array(10),
                    altText: "x",
                    collectedAt: sc.clock.now.toISOString(),
                  },
                  learner,
                ),
              "adding evidence while under review",
              { status: 409 },
            );
            const ids = sc.rt.store.list(C.decision).map((x: any) => x.id);
            expectEq(new Set(ids).size, ids.length, "distinct decision ids");
            const v = sc.rt.store.version(C.portfolio, "P1");
            await expectRefused(
              () =>
                Promise.resolve().then(() =>
                  sc.rt.store.put(C.portfolio, "P1", { x: 1 }, { ifVersion: v - 1 }),
                ),
              "a write based on an old version",
              { status: 409 },
            );
            before = snap();
            counters = sc.rt.store.counters();
          },
        );
        await p.check(
          "a transaction that fails part-way leaves nothing behind, even after a restart",
          async () => {
            let threw = false;
            try {
              sc.rt.store.transaction((tx) => {
                tx.put("qa.drill", "half-1", { n: 1 });
                tx.put("qa.drill", "half-2", { n: 2 });
                throw new Error("simulated failure after two writes");
              });
            } catch {
              threw = true;
            }
            expect(threw, "the failing transaction did not throw");
            expectEq(
              sc.rt.store.count("qa.drill"),
              0,
              "documents visible after a failed transaction",
            );
            sc = await sc.reopen();
            expectEq(sc.rt.store.count("qa.drill"), 0, "documents found after a restart");
            sc.rt.store.transaction((tx) => {
              tx.put("qa.drill", "ok-1", { n: 1 });
              tx.put("qa.drill", "ok-2", { n: 2 });
            });
            sc = await sc.reopen();
            expectEq(
              sc.rt.store.count("qa.drill"),
              2,
              "documents of a committed transaction after a restart",
            );
            sc.rt.store.delete("qa.drill", "ok-1");
            sc.rt.store.delete("qa.drill", "ok-2");
            before = snap();
            counters = sc.rt.store.counters();
          },
        );
        await p.check(
          "compact the journal into a snapshot, restart again: still identical",
          async () => {
            const out = (sc.app.store as JournalStore).compact();
            expect(out.snapshotBytes > 500, "snapshot is empty");
            sc = await sc.reopen();
            const rec = (sc.app.store as JournalStore).recovery;
            expect(rec.snapshotLoaded === true, "the snapshot was not loaded");
            await same("after compaction and a restart");
            p.measure("snapshotKiB", out.snapshotBytes / 1024);
          },
        );
      },
    ),
);
