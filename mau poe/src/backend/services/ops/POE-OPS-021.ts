import { defineService } from "../../core/service";
import {
  bySize,
  expect,
  expectEq,
  runProbe,
  type Profile,
  type ProbeReport,
} from "../../core/probe";
import { listZip, readZip } from "../../core/zipread";
import { verifyManifestSignature, type Manifest } from "../../core/manifest";
import { A, ACTORS, makeNoisePng, seedLearners, sleep, type Scratch } from "../../runtime/scratch";
import { C } from "../../runtime/collections";

/**
 * Large portfolio generation test. Builds a portfolio with many evidence files, then generates its export package through the real
 * background-job path and proves, by opening the package afterwards, that it is complete and correct:
 *  - every evidence file is in the ZIP, every CRC is good, and every hash in the signed manifest matches the bytes inside;
 *  - the request returns at once and the work runs as a job (nothing is built inside the request);
 *  - while packaging, memory use stays far below the size of the data (files are streamed, never all held at once);
 *  - the per-portfolio reports still answer on a portfolio this big.
 * Sizes and times are measured here; they are evidence about this run, not a promise about production.
 */
export default defineService<{ profile?: Profile }, ProbeReport>(
  {
    code: "POE-OPS-021",
    name: "Test large portfolio generation",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (i, ctx) =>
    runProbe(
      ctx,
      {
        code: "POE-OPS-021",
        title: "Large portfolio generation",
        profile: i.profile,
        scratch: { demo: true },
      },
      async (p, s, profile) => {
        const sc = s as Scratch;
        const small = bySize(profile, 40, 300, 1500);
        const bigN = bySize(profile, 12, 40, 120);
        const learner = A("L1", "student");
        const upload = (bytes: Uint8Array, title: string) =>
          sc.call<any>(
            "POE-EVID-001",
            {
              portfolioId: "P1",
              title,
              filename: "e.png",
              mime: "image/png",
              bytes,
              altText: "Learner measuring a plank on a workbench",
              collectedAt: sc.clock.now.toISOString(),
              criterionIds: ["C1", "C2", "C3", "C4"].slice(0, 1 + (title.length % 4)),
            },
            learner,
          );
        let totalBytes = 0;
        let count = sc.rt.store.list(C.evidence, (e: any) => e.portfolioId === "P1").length; // the demo photograph E1 is already there
        await p.check(
          `${small} small and ${bigN} large (about 0.9 MB) evidence files are added to one portfolio`,
          async () => {
            const t0 = performance.now();
            for (let k = 0; k < small; k++) {
              const f = await makeNoisePng(640, 480, 10000 + k, 4);
              const r = await upload(f, `Small item ${k}`);
              expect(
                !!r.evidenceId,
                `small upload ${k} refused: ${JSON.stringify(r.problems ?? r).slice(0, 120)}`,
              );
              totalBytes += f.length;
              count++;
            }
            for (let k = 0; k < bigN; k++) {
              const f = await makeNoisePng(640, 480, 20000 + k, 480);
              const r = await upload(f, `Large item ${k}`);
              expect(
                !!r.evidenceId,
                `large upload ${k} refused: ${JSON.stringify(r.problems ?? r).slice(0, 120)}`,
              );
              totalBytes += f.length;
              count++;
            }
            p.measure("evidenceFiles", count);
            p.measure("evidenceMiB", totalBytes / 1048576);
            p.measure("buildSeconds", (performance.now() - t0) / 1000);
          },
          { timeoutMs: 600_000 },
        );
        let exportId = "";
        await p.check(
          "the export request returns at once and runs as a background job",
          async () => {
            const t0 = performance.now();
            const r = await sc.call<any>(
              "POE-OPS-001",
              { op: "request", portfolioId: "P1" },
              learner,
            );
            const ms = performance.now() - t0;
            exportId = r.exportId;
            expect(
              r.status === "queued" && !!r.jobId,
              `expected a queued job, got ${JSON.stringify(r)}`,
            );
            expect(ms < 1000, `request took ${Math.round(ms)} ms; it should only enqueue`);
            const again = await sc.call<any>(
              "POE-OPS-001",
              { op: "request", portfolioId: "P1" },
              learner,
            );
            expectEq(again.exportId, exportId, "repeated request while one is in flight");
            expect(again.deduplicated === true, "repeated request was not reported as a duplicate");
            p.measure("requestMs", ms);
          },
        );
        let blobKey = "";
        let peakGrowthMiB = 0;
        await p.check(
          "the job completes; memory stays far below the size of the data while packaging",
          async () => {
            const base = process.memoryUsage().heapUsed;
            let peak = base;
            const timer = setInterval(() => {
              peak = Math.max(peak, process.memoryUsage().heapUsed);
            }, 2);
            const t0 = performance.now();
            try {
              for (let r = 0; r < 40; r++) {
                await sc.settle();
                const st = await sc.call<any>("POE-OPS-001", { op: "status", exportId }, learner);
                if (st.export.status === "done") break;
                if (st.export.status === "failed")
                  throw new Error(`export failed: ${st.export.error}`);
                await sleep(1);
              }
            } finally {
              clearInterval(timer);
            }
            const st = await sc.call<any>("POE-OPS-001", { op: "status", exportId }, learner);
            expectEq(st.export.status, "done", "export status");
            blobKey = st.export.blobKey;
            peakGrowthMiB = (peak - base) / 1048576;
            p.measure("packageSeconds", (performance.now() - t0) / 1000);
            p.measure("packageMiB", st.export.sizeBytes / 1048576);
            p.measure("peakHeapGrowthMiB", peakGrowthMiB);
            if (totalBytes > 30 * 1048576)
              expect(
                peakGrowthMiB < (totalBytes / 1048576) * 0.5,
                `heap grew by ${peakGrowthMiB.toFixed(1)} MiB while packaging ${(totalBytes / 1048576).toFixed(1)} MiB; files are not being streamed`,
              );
            else
              p.note(
                'Data set too small to prove streaming by memory growth; use profile "standard" or "heavy" for that proof.',
              );
          },
          { timeoutMs: 600_000 },
        );
        await p.check(
          "the package opens: every file present, every CRC good, every manifest hash matches the bytes, signature valid",
          async () => {
            const raw = await sc.rt.blobs.readAll(blobKey, 2 * 1024 ** 3);
            const entries = readZip(raw);
            const files = entries.filter((e) => e.name.startsWith("evidence/"));
            expectEq(files.length, count, "evidence files in the package");
            expect(
              entries.every((e) => e.crcOk),
              `CRC failed for: ${entries
                .filter((e) => !e.crcOk)
                .map((e) => e.name)
                .slice(0, 3)
                .join(", ")}`,
            );
            const man = JSON.parse(
              Buffer.from(entries.find((e) => e.name === "MANIFEST.json")!.data).toString(),
            ) as Manifest;
            const bySha = new Map(entries.map((e) => [e.name, e.sha256]));
            for (const m of man.entries) {
              if (m.path === "MANIFEST.json") continue;
              expect(
                bySha.get(m.path) === m.sha256,
                `manifest hash for ${m.path} does not match the packaged bytes`,
              );
            }
            expectEq(
              man.entries.filter((m) => m.path.startsWith("evidence/")).length,
              count,
              "manifest entries for evidence",
            );
            const key = Buffer.from(sc.rt.keys.derive("export-manifest")).toString("hex");
            expect(verifyManifestSignature(man, key), "manifest signature does not verify");
            expect(
              listZip(raw).length === count + 2,
              "package should hold the evidence files, an index and the manifest",
            );
            p.measure("zipEntries", entries.length);
          },
        );
        await p.check(
          "every packaged file equals what the learner uploaded (stored hash = manifest hash)",
          async () => {
            const man = JSON.parse(
              Buffer.from(
                readZip(await sc.rt.blobs.readAll(blobKey, 2 * 1024 ** 3)).find(
                  (e) => e.name === "MANIFEST.json",
                )!.data,
              ).toString(),
            ) as Manifest;
            const stored = new Set(
              sc.rt.store
                .list<{ sha256: string }>(C.evidence, (e: any) => e.portfolioId === "P1")
                .map((x) => x.doc.sha256),
            );
            const packaged = man.entries
              .filter((m) => m.path.startsWith("evidence/") && !m.path.includes("index"))
              .map((m) => m.sha256);
            expect(
              packaged.every((h) => stored.has(h)),
              "a packaged file has a hash that no evidence record holds",
            );
            expectEq(
              new Set(packaged).size,
              new Set(
                sc.rt.store
                  .list<{ sha256: string }>(C.evidence, (e: any) => e.portfolioId === "P1")
                  .map((x) => x.doc.sha256),
              ).size,
              "distinct file hashes packaged versus stored",
            );
          },
        );
        await p.check("reports still answer quickly on the large portfolio", async () => {
          const t0 = performance.now();
          const miss = await sc.call<any>(
            "POE-REP-008",
            { scope: "portfolio", portfolioId: "P1" },
            ACTORS.admin,
          );
          const t1 = performance.now();
          const tl = await sc.call<any>(
            "POE-AUTO-025",
            { portfolioId: "P1", limit: 1000 },
            learner,
          );
          const t2 = performance.now();
          expect(miss.rows.length > 0 && tl.items.length > 0, "reports returned nothing");
          p.measure("missingEvidenceReportMs", t1 - t0);
          p.measure("timelineMs", t2 - t1);
          expect(t1 - t0 < 5000 && t2 - t1 < 5000, "a report took more than 5 seconds");
        });
        p.note(
          "Times and memory are measured in this run only (one Node process, local disk). They are not a production capacity claim (POE-OPS-025).",
        );
      },
    ),
);
