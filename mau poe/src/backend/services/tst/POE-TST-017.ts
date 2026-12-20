import { defineService } from "../../core/service";
import { expect, expectEq, expectRefused, runProbe, type ProbeReport } from "../../core/probe";
import { ACTORS, makeNoisePng, submitDemo, type Scratch } from "../../runtime/scratch";
import { C } from "../../runtime/collections";

/**
 * Integration test that submitted evidence versions are preserved. On a durable instance (real journal, real encrypted files) a
 * learner adds a new version of evidence: the original record keeps its hash and file, both files remain readable and intact, the
 * history lists both in order, replacing in place is refused and audited, a second version of an already superseded item is refused,
 * and nothing changes once an assessor has decided on the evidence. The same facts are re-checked after a restart.
 */
export default defineService<Record<string, never>, ProbeReport>(
  {
    code: "POE-TST-017",
    name: "Test that submitted evidence versions remain preserved",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (_i, ctx) =>
    runProbe(
      ctx,
      {
        code: "POE-TST-017",
        title: "Evidence versions preserved",
        profile: "smoke",
        scratch: { durable: true, demo: true },
      },
      async (p, s) => {
        let sc = s as Scratch;
        const L = ACTORS.learner;
        let original: any;
        let newId = "";
        let origBytes = "";
        let newBytes = "";
        const hex = async (key: string) =>
          Buffer.from(await sc.rt.blobs.readAll(key)).toString("base64");
        await p.check(
          "the new file is stored; adding it as a new version leaves the original record and file exactly as uploaded",
          async () => {
            original = JSON.parse(JSON.stringify(sc.rt.store.get(C.evidence, "E1")));
            origBytes = await hex(original.fileKey);
            const st = await sc.call<any>(
              "POE-SEC-012",
              {
                op: "store",
                portfolioId: "P1",
                filename: "bench-v2.png",
                mime: "image/png",
                bytes: await makeNoisePng(640, 480, 31, 8),
              },
              L,
            );
            expect(st.stored !== false, "file not stored");
            const fileId =
              st.fileId ??
              st.id ??
              sc.rt.store.list<any>(C.fileMeta).find((f) => f.doc.name === "bench-v2.png")?.id;
            expect(!!fileId, "no file id");
            const r = await sc.call<any>(
              "POE-AUD-002",
              {
                op: "supersede",
                evidenceId: "E1",
                newFileId: fileId,
                title: "Bench photo (clearer)",
                reason: "The first photo was blurred",
              },
              L,
            );
            expectEq(
              [r.version, r.supersedes, r.originalPreserved],
              [2, "E1", true],
              "supersede result",
            );
            newId = r.evidenceId;
            const now = sc.rt.store.get<any>(C.evidence, "E1");
            expectEq(
              [now.sha256, now.fileKey, now.title, now.sizeBytes, now.version, now.submittedAt],
              [
                original.sha256,
                original.fileKey,
                original.title,
                original.sizeBytes,
                original.version,
                original.submittedAt,
              ],
              "original record fields",
            );
            expectEq(
              [now.status, now.supersededBy],
              ["superseded", newId],
              "original marked as superseded",
            );
            expectEq(await hex(original.fileKey), origBytes, "original file bytes");
            const nv = sc.rt.store.get<any>(C.evidence, newId);
            newBytes = await hex(nv.fileKey);
            expect(
              nv.sha256 !== original.sha256 && nv.fileKey !== original.fileKey,
              "new version shares the old file",
            );
            expectEq(nv.supersedes, "E1", "link back");
          },
        );
        await p.check(
          "the history lists both versions in order and every stored file passes its integrity check",
          async () => {
            const h = await sc.call<any>("POE-AUD-002", { op: "history", evidenceId: newId }, L);
            expectEq(
              h.versions.map((v: any) => [v.id, v.version, v.status]),
              [
                ["E1", 1, "superseded"],
                [newId, 2, "submitted"],
              ],
              "history",
            );
            for (const k of [original.fileKey, sc.rt.store.get<any>(C.evidence, newId).fileKey])
              expectEq((await sc.rt.blobs.verify(k)).ok, true, `integrity of ${k.slice(0, 8)}`);
            const chain = await sc.call<any>(
              "POE-AUD-003",
              {
                versions: h.versions.map((v: any) => ({
                  id: v.id,
                  versionNo: v.version,
                  sha256: v.sha256,
                  supersedes: v.id === newId ? "E1" : undefined,
                  uploadedBy: "L1",
                  uploadedAt: v.submittedAt,
                })),
              },
              ACTORS.admin,
            );
            expectEq([chain.head, chain.problems], [newId, []], "version chain");
            const ref = await sc.call<any>("POE-STO-020", { deep: true });
            expect(
              ref.ok === true,
              `references: ${JSON.stringify(ref.checks.filter((c: any) => !c.ok)).slice(0, 200)}`,
            );
          },
        );
        await p.check(
          "replacing in place is refused and audited; a superseded item cannot be superseded again; another learner cannot add a version",
          async () => {
            await expectRefused(
              () => sc.call("POE-AUD-002", { op: "replace_in_place", evidenceId: newId }, L),
              "replace in place",
              { status: 409 },
            );
            expect(
              sc.rt.store
                .list<any>("audit.chain")
                .some((x) => x.doc.payload?.action === "evidence.replace_refused"),
              "the refused replacement was not audited",
            );
            await expectRefused(
              () =>
                sc.call(
                  "POE-AUD-002",
                  { op: "supersede", evidenceId: "E1", newFileId: "x", reason: "again please" },
                  L,
                ),
              "a second version of an already superseded item",
              { status: 409 },
            );
            await expectRefused(
              () =>
                sc.call(
                  "POE-AUD-002",
                  {
                    op: "supersede",
                    evidenceId: newId,
                    newFileId: "x",
                    reason: "not my portfolio",
                  },
                  ACTORS.learner2,
                ),
              "another learner",
              { status: 403 },
            );
            expectEq(
              sc.rt.store.get<any>(C.evidence, "E1").supersededBy,
              newId,
              "link survived the refused attempts",
            );
          },
        );
        await p.check("the same holds after a restart of the instance", async () => {
          sc = await sc.reopen();
          const e1 = sc.rt.store.get<any>(C.evidence, "E1");
          expectEq(
            [e1.sha256, e1.fileKey, e1.status, e1.supersededBy],
            [original.sha256, original.fileKey, "superseded", newId],
            "original after restart",
          );
          expectEq(await hex(original.fileKey), origBytes, "original file after restart");
          expectEq(
            await hex(sc.rt.store.get<any>(C.evidence, newId).fileKey),
            newBytes,
            "new file after restart",
          );
          expectEq(
            (await sc.call<any>("POE-AUD-002", { op: "history", evidenceId: "E1" }, L)).versions
              .length,
            2,
            "versions after restart",
          );
        });
        await p.check(
          "once an assessor has decided on evidence, no new version of it can be added; the learner adds new evidence instead",
          async () => {
            await submitDemo(sc);
            await sc.settle();
            await sc.call(
              "POE-AUD-008",
              {
                op: "record",
                portfolioId: "P1",
                criterionId: "C1",
                outcome: "competent",
                rationale: "Observed and evidenced adequately across the task",
              },
              ACTORS.assessor,
            );
            await expectRefused(
              () =>
                sc.call(
                  "POE-AUD-002",
                  {
                    op: "supersede",
                    evidenceId: newId,
                    newFileId: "x",
                    reason: "swap after the decision",
                  },
                  L,
                ),
              "a new version after submission and a decision",
              { status: 409 },
            );
            expectEq(
              sc.rt.store.get<any>(C.evidence, newId).version,
              2,
              "version after the refusal",
            );
          },
        );
      },
    ),
);
