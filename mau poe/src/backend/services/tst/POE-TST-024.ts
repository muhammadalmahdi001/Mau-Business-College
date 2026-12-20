import { defineService } from "../../core/service";
import { expect, expectEq, expectRefused, runProbe, type ProbeReport } from "../../core/probe";
import { A, ACTORS, verifyDemo, type Scratch } from "../../runtime/scratch";
import { C } from "../../runtime/collections";

/**
 * Test of retention and authorised disposal on a durable instance. A verified portfolio is archived; nothing is proposed for disposal
 * until its retention period has really passed; a legal hold stops approval and execution, and can be lifted only by a different
 * officer; disposal needs two different approvers; executing it removes the stored files and leaves a tombstone with what a regulator
 * may still need, while decisions and the audit trail stay untouched; running it again does nothing more; and a portfolio that is
 * still active can never be disposed of.
 */
export default defineService<Record<string, never>, ProbeReport>(
  {
    code: "POE-TST-024",
    name: "Test retention and authorised disposal",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (_i, ctx) =>
    runProbe(
      ctx,
      {
        code: "POE-TST-024",
        title: "Retention and authorised disposal",
        profile: "smoke",
        scratch: { durable: true, demo: true },
      },
      async (p, s) => {
        const sc = s as Scratch;
        const R1 = A("R1", "registrar", "institution_admin");
        const R2 = A("R2", "registrar", "institution_admin");
        const sweep = (years = 1) => sc.call<any>("POE-AUTO-008", { retentionYears: years }, R1);
        let fileKey = "";
        let holdId = "";
        const decisions = () => sc.rt.store.count(C.decision);
        await p.check(
          "a portfolio that is still active or under review cannot be disposed of, and is never proposed",
          async () => {
            const may = await sc.call<any>(
              "POE-SEC-025",
              { op: "may_delete", portfolioId: "P1" },
              R1,
            );
            expectEq(may.mayDelete, false, "may delete an active portfolio");
            expect(
              may.blockers.some((b: string) => /active/.test(b)),
              `blockers: ${may.blockers}`,
            );
            const r = await sweep();
            expectEq([r.examined, r.proposed.length], [0, 0], "sweep over an active portfolio");
          },
        );
        await p.check(
          "after verification and archiving, nothing is proposed until the retention period has passed",
          async () => {
            await verifyDemo(sc);
            await sc.call("POE-CORE-010", { portfolioId: "P1", to: "archived" }, R1);
            fileKey = sc.rt.store.get<any>(C.evidence, "E1").fileKey;
            const r = await sweep(1);
            expectEq(
              [r.examined, r.proposed.length, r.retained],
              [1, 0, 1],
              "sweep straight after archiving",
            );
            sc.tick(364 * 86400_000);
            expectEq((await sweep(1)).proposed.length, 0, "sweep one day short of a year");
            sc.tick(2 * 86400_000);
            const due = await sweep(1);
            expectEq(
              due.proposed.map((x: any) => x.portfolioId),
              ["P1"],
              "sweep after a year",
            );
            expectEq(
              sc.rt.store.get<any>(C.disposal, "D-P1").status,
              "proposed",
              "proposal status",
            );
            expectEq((await sweep(1)).proposed.length, 0, "a repeated sweep proposes it again");
          },
        );
        await p.check(
          "a legal hold stops approval; it cannot be lifted by the person who placed it; a different officer lifts it",
          async () => {
            holdId = (
              await sc.call<any>(
                "POE-SEC-025",
                {
                  op: "place",
                  scope: "portfolio",
                  targetId: "P1",
                  reason: "Regulator inquiry into assessment practice",
                  authority: "KNEC/INQ/2026/114",
                },
                R1,
              )
            ).hold.id;
            await expectRefused(
              () => sc.call("POE-SEC-025", { op: "approve_disposal", disposalId: "D-P1" }, R2),
              "approving disposal under a hold",
              { status: 409 },
            );
            expectEq(
              (await sc.call<any>("POE-SEC-025", { op: "may_delete", portfolioId: "P1" }, R1))
                .mayDelete,
              false,
              "may delete under a hold",
            );
            await expectRefused(
              () =>
                sc.call(
                  "POE-SEC-025",
                  { op: "release", holdId, reason: "Inquiry is over, releasing it" },
                  R1,
                ),
              "the person who placed the hold releasing it",
            );
            await sc.call(
              "POE-SEC-025",
              { op: "release", holdId, reason: "Inquiry closed by the regulator on 2026-10-01" },
              R2,
            );
            expectEq(
              (await sc.call<any>("POE-SEC-025", { op: "may_delete", portfolioId: "P1" }, R1))
                .mayDelete,
              true,
              "may delete after release",
            );
          },
        );
        await p.check(
          "disposal needs two different approvers and the right roles; it cannot run before it is approved",
          async () => {
            await expectRefused(
              () => sc.call("POE-STO-016", { disposalId: "D-P1" }, R1),
              "executing an unapproved disposal",
              { status: 409 },
            );
            await expectRefused(
              () =>
                sc.call(
                  "POE-SEC-025",
                  { op: "approve_disposal", disposalId: "D-P1" },
                  ACTORS.learner,
                ),
              "a learner approving",
              { status: 403 },
            );
            await expectRefused(
              () =>
                sc.call(
                  "POE-SEC-025",
                  { op: "approve_disposal", disposalId: "D-P1" },
                  ACTORS.assessor,
                ),
              "an assessor approving",
            );
            expectEq(
              (
                await sc.call<any>(
                  "POE-SEC-025",
                  { op: "approve_disposal", disposalId: "D-P1" },
                  R1,
                )
              ).status,
              "proposed",
              "after one approval",
            );
            await expectRefused(
              () => sc.call("POE-SEC-025", { op: "approve_disposal", disposalId: "D-P1" }, R1),
              "the same person approving twice",
              { status: 409 },
            );
            await expectRefused(
              () => sc.call("POE-STO-016", { disposalId: "D-P1" }, R1),
              "executing after one approval",
              { status: 409 },
            );
            expectEq(
              (
                await sc.call<any>(
                  "POE-SEC-025",
                  { op: "approve_disposal", disposalId: "D-P1" },
                  R2,
                )
              ).status,
              "approved",
              "after two approvals",
            );
            await expectRefused(
              () => sc.call("POE-STO-016", { disposalId: "D-P1" }, ACTORS.learner),
              "a learner executing",
              { status: 403 },
            );
          },
        );
        await p.check("a hold placed after approval still stops execution", async () => {
          const h = (
            await sc.call<any>(
              "POE-SEC-025",
              {
                op: "place",
                scope: "learner",
                targetId: "L1",
                reason: "Disciplinary matter opened after approval",
                authority: "Case DC/77",
              },
              R1,
            )
          ).hold.id;
          await expectRefused(
            () => sc.call("POE-STO-016", { disposalId: "D-P1" }, R1),
            "executing under a new hold",
            { status: 409 },
          );
          expectEq(
            (await sc.rt.blobs.verify(fileKey)).ok,
            true,
            "file after the refused execution",
          );
          await sc.call(
            "POE-SEC-025",
            { op: "release", holdId: h, reason: "Disciplinary matter dismissed on 2026-10-20" },
            R2,
          );
        });
        await p.check(
          "execution removes the stored files and leaves a tombstone; decisions and the audit trail are untouched; it cannot be repeated",
          async () => {
            const dec = decisions();
            const auditBefore = sc.rt.store.count("audit.chain");
            const out = await sc.call<any>("POE-STO-016", { disposalId: "D-P1" }, R1);
            expectEq(
              [out.evidenceTombstoned >= 1, out.blobsRemoved >= 1],
              [true, true],
              "execution result",
            );
            expect(!sc.rt.blobs.head(fileKey), "the stored file is still in storage");
            const t = sc.rt.store.get<any>(C.evidence, "E1");
            expectEq(
              [t.status, !!t.disposedAt, !!t.sha256, !!t.title, t.fileKey],
              ["disposed", true, true, true, undefined],
              "tombstone",
            );
            expectEq(decisions(), dec, "decisions after disposal");
            expect(sc.rt.store.count("audit.chain") > auditBefore, "disposal was not audited");
            expect(
              sc.rt.store
                .list<any>("audit.chain")
                .some((x) => x.doc.payload?.action === "retention.disposed"),
              "no retention.disposed audit entry",
            );
            expectEq(
              sc.rt.store.list<any>(C.fileMeta).filter((f) => f.doc.evidenceId === "E1").length,
              0,
              "file records left behind",
            );
            expectEq(
              (await sc.call<any>("POE-STO-016", { disposalId: "D-P1" }, R1)).alreadyDone,
              true,
              "second execution",
            );
            const ref = await sc.call<any>("POE-STO-020", { deep: true });
            expect(
              ref.ok === true,
              `references after disposal: ${JSON.stringify(ref.checks.filter((c: any) => !c.ok)).slice(0, 200)}`,
            );
            sc.close = sc.close;
            const re = await sc.reopen();
            expectEq(
              re.rt.store.get<any>(C.evidence, "E1").status,
              "disposed",
              "tombstone after a restart",
            );
            expect(!re.rt.blobs.head(fileKey), "file back after a restart");
            Object.assign(sc, re);
          },
        );
      },
    ),
);
