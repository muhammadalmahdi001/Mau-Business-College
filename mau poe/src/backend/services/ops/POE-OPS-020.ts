import { createHash } from "node:crypto";
import { defineService } from "../../core/service";
import {
  bySize,
  expect,
  expectEq,
  runProbe,
  type Profile,
  type ProbeReport,
} from "../../core/probe";
import {
  A,
  ACTORS,
  httpCall,
  httpService,
  makeNoisePng,
  percentile,
  seedLearners,
  type Scratch,
} from "../../runtime/scratch";
import { C } from "../../runtime/collections";
import type { EvidenceDoc } from "../../runtime/domain";

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
/**
 * Concurrent evidence upload test. Many learners upload at the same moment, some through the one-shot path and some through resumable
 * chunked sessions over real HTTP, and the probe then checks what contention can break:
 *  - every stored file decrypts to exactly the bytes that were sent (no mixing between uploads);
 *  - parallel chunks of ONE session are all kept, in any order, and a re-sent chunk is accepted once;
 *  - a damaged chunk and a conflicting chunk are refused while the other sessions carry on;
 *  - identical files uploaded at once share one stored copy with a correct reference count;
 *  - a storage quota is never exceeded by uploads that race each other;
 *  - invalid and oversized files are refused and leave nothing behind;
 *  - storage bookkeeping (blobs, file records, evidence) is consistent afterwards.
 */
export default defineService<{ profile?: Profile }, ProbeReport>(
  {
    code: "POE-OPS-020",
    name: "Test concurrent evidence uploads",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (i, ctx) =>
    runProbe(
      ctx,
      {
        code: "POE-OPS-020",
        title: "Concurrent evidence uploads",
        profile: i.profile,
        scratch: { demo: false, devActor: true },
      },
      async (p, s, profile) => {
        const sc = s as Scratch;
        const learners = bySize(profile, 8, 30, 120);
        const sessions = bySize(profile, 6, 20, 60);
        const rows = bySize(profile, 6, 10, 14);
        const big = bySize(profile, 120, 140, 160);
        const W = 640,
          H = 480;
        seedLearners(sc, learners + 1);
        sc.rt.store.put("poe.person", "T1", { id: "T1", name: "Tom", kind: "staff" });
        const srv = await sc.listen();
        const upload = (k: number, bytes: Uint8Array, over: Record<string, unknown> = {}) =>
          sc.call<any>(
            "POE-EVID-001",
            {
              portfolioId: `P${k}`,
              title: `Bench photo ${k}`,
              filename: `p${k}.png`,
              mime: "image/png",
              bytes,
              altText: "Learner measuring a plank on a workbench",
              collectedAt: sc.clock.now.toISOString(),
              ...over,
            },
            A(`L${k}`, "student"),
          );
        try {
          await p.check(
            `${learners} learners upload different files at the same moment: each stored file is byte-identical to what was sent`,
            async () => {
              const files = await Promise.all(
                Array.from({ length: learners }, (_, k) => makeNoisePng(W, H, k + 1, rows)),
              );
              const t0 = performance.now();
              const res = await Promise.all(files.map((f, k) => upload(k + 1, f)));
              const ms = performance.now() - t0;
              res.forEach((r, k) => {
                expect(
                  !!r.evidenceId,
                  `learner L${k + 1}'s upload was not accepted: ${JSON.stringify(r.problems ?? r).slice(0, 160)}`,
                );
                expectEq(r.sha256, sha(files[k]), `stored hash for L${k + 1}`);
              });
              expectEq(
                new Set(res.map((r) => r.evidenceId)).size,
                learners,
                "distinct evidence ids",
              );
              for (let k = 0; k < learners; k++) {
                const ev = sc.rt.store.get<EvidenceDoc>(C.evidence, res[k].evidenceId)!;
                expectEq(ev.learnerId, `L${k + 1}`, "evidence owner");
                const back = await sc.rt.blobs.readAll(ev.fileKey!);
                expect(
                  sha(back) === sha(files[k]),
                  `stored bytes for L${k + 1} differ from the bytes uploaded`,
                );
              }
              p.measure("parallelUploads", learners);
              p.measure("parallelUploadsPerSecond", learners / (ms / 1000));
              p.measure("fileKiB", Math.round(files[0].length / 1024));
            },
          );
          await p.check(
            "one learner uploads many files to one portfolio at once: all are kept with unique ids",
            async () => {
              const n = bySize(profile, 8, 25, 60);
              const files = await Promise.all(
                Array.from({ length: n }, (_, k) => makeNoisePng(W, H, 5000 + k, rows)),
              );
              const before = sc.rt.store.list(
                C.evidence,
                (e: any) => e.portfolioId === "P1",
              ).length;
              const res = await Promise.all(
                files.map((f, k) => upload(1, f, { title: `Step ${k + 1} photo` })),
              );
              expect(
                res.every((r) => !!r.evidenceId),
                "every parallel upload was accepted",
              );
              expectEq(new Set(res.map((r) => r.evidenceId)).size, n, "distinct evidence ids");
              expectEq(
                sc.rt.store.list(C.evidence, (e: any) => e.portfolioId === "P1").length - before,
                n,
                "evidence records added to P1",
              );
            },
          );
          await p.check(
            `${sessions} resumable sessions upload in parallel, chunks out of order and in parallel, one chunk re-sent: every file arrives intact`,
            async () => {
              const jobs = Array.from({ length: sessions }, async (_, k) => {
                const owner = A(`L${k + 1}`, "student");
                const bytes = await makeNoisePng(W, H, 900 + k, big);
                const id = `sess-${k + 1}-${bytes.length}`;
                const chunk = 64 * 1024;
                const st = await httpService(srv.url, owner, "POE-ACC-009", {
                  op: "start",
                  id,
                  portfolioId: `P${k + 1}`,
                  filename: `big${k}.png`,
                  mime: "image/png",
                  totalBytes: bytes.length,
                  chunkSize: chunk,
                });
                expect(st.status === 200, `start refused: ${JSON.stringify(st.body)}`);
                const offsets: number[] = [];
                for (let o = 0; o < bytes.length; o += chunk) offsets.push(o);
                const order = [...offsets].reverse();
                const put = (
                  o: number,
                  data = bytes.subarray(o, Math.min(o + chunk, bytes.length)),
                  hash = sha(data),
                ) =>
                  httpCall(srv.url, owner, `/api/poe/uploads/${id}/chunk`, {
                    method: "PUT",
                    raw: data,
                    headers: { "x-chunk-offset": String(o), "x-chunk-sha256": hash },
                  });
                const first = await Promise.all(order.map((o) => put(o)));
                expect(
                  first.every((r) => r.status === 200),
                  `a chunk was refused: ${first.find((r) => r.status !== 200)?.status} ${JSON.stringify(first.find((r) => r.status !== 200)?.body)}`,
                );
                const again = await put(offsets[1] ?? 0);
                expect(
                  again.status === 200 && again.body?.data?.duplicate === true,
                  "re-sent identical chunk was not accepted as a duplicate",
                );
                const fin = await httpService(srv.url, owner, "POE-ACC-009", {
                  op: "finish",
                  sessionId: id,
                  expectSha256: sha(bytes),
                });
                expect(
                  fin.status === 200,
                  `finish refused: ${fin.status} ${JSON.stringify(fin.body).slice(0, 200)}`,
                );
                expectEq(fin.body.data.sha256, sha(bytes), "assembled file hash");
                const done = await sc.call<any>(
                  "POE-ACC-009",
                  {
                    op: "commit",
                    sessionId: id,
                    title: `Large photo ${k + 1}`,
                    altText: "Learner measuring a plank on a workbench",
                  },
                  owner,
                );
                expect(
                  !!done.evidenceId,
                  `commit refused: ${JSON.stringify(done.problems ?? done).slice(0, 160)}`,
                );
                const ev = sc.rt.store.get<EvidenceDoc>(C.evidence, done.evidenceId)!;
                expect(
                  sha(await sc.rt.blobs.readAll(ev.fileKey!)) === sha(bytes),
                  `committed bytes for session ${id} differ from what was sent`,
                );
                return offsets.length;
              });
              const chunks = (await Promise.all(jobs)).reduce((a, b) => a + b, 0);
              p.measure("resumableSessions", sessions);
              p.measure("chunksSent", chunks);
              expect(chunks > sessions, "files were large enough to need several chunks");
            },
          );
          await p.check(
            "a damaged chunk and a conflicting chunk are refused; the session still completes with correct bytes",
            async () => {
              const owner = A("L2", "student");
              const bytes = await makeNoisePng(W, H, 31337, big);
              const id = `damaged-${bytes.length}`;
              const chunk = 64 * 1024;
              await httpService(srv.url, owner, "POE-ACC-009", {
                op: "start",
                id,
                portfolioId: "P2",
                filename: "d.png",
                mime: "image/png",
                totalBytes: bytes.length,
                chunkSize: chunk,
              });
              const part = (o: number) => bytes.subarray(o, Math.min(o + chunk, bytes.length));
              const bad = await httpCall(srv.url, owner, `/api/poe/uploads/${id}/chunk`, {
                method: "PUT",
                raw: part(0),
                headers: { "x-chunk-offset": "0", "x-chunk-sha256": "f".repeat(64) },
              });
              expectEq(bad.status, 422, "status for a chunk whose hash does not match");
              expectEq(bad.body?.error, "CHUNK_CORRUPT", "error code");
              for (let o = 0; o < bytes.length; o += chunk) {
                const r = await httpCall(srv.url, owner, `/api/poe/uploads/${id}/chunk`, {
                  method: "PUT",
                  raw: part(o),
                  headers: { "x-chunk-offset": String(o), "x-chunk-sha256": sha(part(o)) },
                });
                expect(r.status === 200, `good chunk refused after a bad one: ${r.status}`);
              }
              const other = new Uint8Array(part(0));
              other[10] ^= 0xff;
              const clash = await httpCall(srv.url, owner, `/api/poe/uploads/${id}/chunk`, {
                method: "PUT",
                raw: other,
                headers: { "x-chunk-offset": "0", "x-chunk-sha256": sha(other) },
              });
              expectEq(
                clash.status,
                409,
                "status for different bytes on an already received range",
              );
              const stranger = await httpService(srv.url, A("L3", "student"), "POE-ACC-009", {
                op: "status",
                sessionId: id,
              });
              expect(
                stranger.status === 403 || stranger.status === 404,
                `another learner could see the session (HTTP ${stranger.status})`,
              );
              const fin = await httpService(srv.url, owner, "POE-ACC-009", {
                op: "finish",
                sessionId: id,
                expectSha256: sha(bytes),
              });
              expectEq(
                fin.body.data?.sha256,
                sha(bytes),
                "assembled file hash after refused chunks",
              );
            },
          );
          await p.check(
            "identical files uploaded at the same moment share one stored copy with the right reference count",
            async () => {
              const same = await makeNoisePng(W, H, 777, rows);
              const n = Math.min(learners, 6);
              const before = sc.rt.blobs.list().length;
              const res = await Promise.all(
                Array.from({ length: n }, (_, k) =>
                  upload(k + 1, same, { title: `Same photo ${k}` }),
                ),
              );
              expect(
                res.every((r) => !!r.evidenceId),
                "all identical uploads accepted",
              );
              const meta =
                sc.rt.blobs.head(sha(same)) ??
                sc.rt.blobs.list().find((b) => b.sha256 === sha(same));
              expect(!!meta, "the shared blob exists");
              expectEq(
                sc.rt.blobs.list().length - before,
                1,
                "new blobs created for identical content",
              );
              const inv = await sc.call<any>("POE-STO-001", { includeKeys: true });
              expectEq(inv.refMismatches, [], "reference-count mismatches");
              p.measure("sharedCopies", n);
            },
          );
          await p.check(
            "a storage quota is not exceeded by uploads that race each other",
            async () => {
              const one = await makeNoisePng(W, H, 4242, rows);
              const room = 3;
              const limit = one.length * room + 200;
              await sc.call("POE-STO-005", {
                op: "set",
                quotas: {
                  maxFileBytes: limit,
                  perPortfolioBytes: limit,
                  perLearnerBytes: limit * 10,
                  institutionBytes: 1024 ** 3,
                },
              });
              try {
                const portfolio = `P${learners + 1}`;
                const k = learners + 1;
                const files = await Promise.all(
                  Array.from({ length: 10 }, (_, n) => makeNoisePng(W, H, 4300 + n, rows)),
                );
                const res = await Promise.allSettled(
                  files.map((f, n) =>
                    sc.call<any>(
                      "POE-EVID-001",
                      {
                        portfolioId: portfolio,
                        title: `Quota test ${n}`,
                        filename: "q.png",
                        mime: "image/png",
                        bytes: f,
                        altText: "Learner measuring a plank on a workbench",
                        collectedAt: sc.clock.now.toISOString(),
                      },
                      A(`L${k}`, "student"),
                    ),
                  ),
                );
                const stored = sc.rt.store
                  .list<{ sizeBytes: number }>(C.fileMeta, (m: any) => m.portfolioId === portfolio)
                  .reduce((a, m) => a + m.doc.sizeBytes, 0);
                expect(
                  stored <= limit,
                  `portfolio holds ${stored} bytes but the quota is ${limit}`,
                );
                const accepted = res.filter(
                  (r) => r.status === "fulfilled" && (r.value as any).evidenceId,
                ).length;
                expect(
                  accepted >= 1 && accepted <= room + 1,
                  `${accepted} uploads were accepted although only about ${room} fit`,
                );
                const refused = res.filter(
                  (r) => r.status === "rejected" && (r.reason as any)?.code === "QUOTA_EXCEEDED",
                ).length;
                expect(
                  refused >= 10 - accepted - 1,
                  `the rest should be refused with QUOTA_EXCEEDED (got ${refused})`,
                );
                p.measure("quotaBytes", limit);
                p.measure("acceptedWithinQuota", accepted);
                p.measure("refusedOverQuota", refused);
              } finally {
                await sc.call("POE-STO-005", {
                  op: "set",
                  quotas: {
                    perPortfolioBytes: 2 * 1024 ** 3,
                    maxFileBytes: 512 * 1024 ** 2,
                    perLearnerBytes: 5 * 1024 ** 3,
                    institutionBytes: 500 * 1024 ** 3,
                  },
                });
              }
            },
          );
          await p.check(
            "invalid, empty and oversized files mixed into the load are refused and leave nothing behind",
            async () => {
              const blobsBefore = sc.rt.blobs.list().length;
              const filesBefore = sc.rt.store.count(C.fileMeta);
              const evBefore = sc.rt.store.count(C.evidence);
              await sc.call("POE-STO-005", { op: "set", quotas: { maxFileBytes: 100_000 } });
              try {
                const huge = await makeNoisePng(W, H, 99, 200);
                const junk = new Uint8Array(5000).fill(7);
                const bad = await Promise.allSettled([
                  upload(1, huge, { title: "Too big" }),
                  upload(2, junk, { title: "Not an image", filename: "x.png" }),
                  upload(3, new Uint8Array(0), { title: "Empty file" }),
                  upload(4, new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0]), {
                    title: "Truncated PNG",
                  }),
                ]);
                const accepted = bad.filter(
                  (r) => r.status === "fulfilled" && (r.value as any).evidenceId,
                ).length;
                expectEq(accepted, 0, "invalid uploads accepted");
                expectEq(
                  sc.rt.store.count(C.evidence) - evBefore,
                  0,
                  "evidence records created by invalid uploads",
                );
                expectEq(
                  sc.rt.store.count(C.fileMeta) - filesBefore,
                  0,
                  "file records created by invalid uploads",
                );
                expectEq(
                  sc.rt.blobs.list().length - blobsBefore,
                  0,
                  "blobs left behind by invalid uploads",
                );
              } finally {
                await sc.call("POE-STO-005", {
                  op: "set",
                  quotas: { maxFileBytes: 512 * 1024 ** 2 },
                });
              }
            },
          );
          await p.check(
            "afterwards: no orphaned or dangling storage, evidence matches files, audit chain intact",
            async () => {
              await sc.settle();
              const inv = await sc.call<any>("POE-STO-001", { includeKeys: true });
              expectEq(inv.danglingFiles, [], "file records without a blob");
              expectEq(inv.danglingEvidence, [], "evidence without a blob");
              expectEq(inv.refMismatches, [], "reference-count mismatches");
              expect(inv.healthy === true, "storage inventory is not healthy");
              const ref = await sc.call<any>("POE-STO-020", { deep: true });
              expect(
                ref.ok === true,
                `reference verification failed: ${JSON.stringify(ref.checks.filter((c: any) => !c.ok))}`,
              );
              const v = await sc.call<any>("POE-AUD-018", { op: "verify" }, ACTORS.admin);
              expect(
                (v.ok ?? v.valid) !== false && !v.problems?.length,
                `audit chain: ${JSON.stringify(v).slice(0, 200)}`,
              );
              p.measure("blobsStored", inv.blobs.count);
              p.measure("storedMiB", inv.blobs.bytes / 1048576);
              p.measure("orphanBlobs", inv.orphanBlobs.length);
            },
          );
        } finally {
          await srv.stop();
        }
        p.note(
          "Quota, chunk-ordering and concurrency behaviour were measured in one Node process; durations are not a production capacity claim (POE-OPS-025).",
        );
      },
    ),
);
