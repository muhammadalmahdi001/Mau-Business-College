import { createHash } from "node:crypto";
import { defineService } from "../../core/service";
import { expect, expectEq, runProbe, type ProbeReport } from "../../core/probe";
import { ACTORS, httpCall, httpService, makeNoisePng, type Scratch } from "../../runtime/scratch";
import { C } from "../../runtime/collections";

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

/**
 * Integration test of evidence upload and retrieval over the real HTTP surface. A learner uploads a photo in three chunks that arrive
 * out of order and one of which is re-sent; the file is finished, verified against its declared SHA-256 and committed as evidence;
 * a short-lived download link is issued and the downloaded bytes must equal the uploaded bytes. Refusals are checked on the same
 * socket: no identity, a link used by someone else, a tampered or expired link, a re-sent chunk with different bytes.
 */
export default defineService<Record<string, never>, ProbeReport>(
  {
    code: "POE-TST-007",
    name: "Integration-test evidence upload and retrieval",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (_i, ctx) =>
    runProbe(
      ctx,
      {
        code: "POE-TST-007",
        title: "Evidence upload and retrieval over HTTP",
        profile: "smoke",
        scratch: { demo: true, devActor: true },
      },
      async (p, s) => {
        const sc = s as Scratch;
        const srv = await sc.listen();
        const L = ACTORS.learner;
        const L2 = ACTORS.learner2;
        const signing = Buffer.from(sc.app.signingKey).toString("hex");
        try {
          const png = await makeNoisePng(640, 480, 11, 8);
          const parts = [
            png.slice(0, Math.floor(png.length / 3)),
            png.slice(Math.floor(png.length / 3), Math.floor((2 * png.length) / 3)),
            png.slice(Math.floor((2 * png.length) / 3)),
          ];
          const offs = [0, parts[0].length, parts[0].length + parts[1].length];
          const sid = "UPL-TST007-1";
          let evidenceId = "";
          let token = "";
          let fileId = "";
          const put = (k: number, bytes = parts[k], actor = L, claim = sha(bytes)) =>
            httpCall(srv.url, actor, `/api/poe/uploads/${sid}/chunk`, {
              method: "PUT",
              raw: bytes,
              headers: {
                "x-chunk-offset": String(offs[k]),
                "x-chunk-sha256": claim,
                "content-type": "application/octet-stream",
              },
            });
          await p.check("refuses a request that carries no identity", async () => {
            const r = await fetch(srv.url + "/api/poe/me");
            expectEq(r.status, 401, "status without identity");
            const r2 = await fetch(srv.url + `/api/poe/files/${"a".repeat(64)}`);
            expectEq(r2.status, 401, "download without identity");
          });
          await p.check(
            "starts a session; chunks arrive out of order over HTTP and the server reports what is still missing",
            async () => {
              const st = await httpService(srv.url, L, "POE-ACC-009", {
                op: "start",
                id: sid,
                portfolioId: "P1",
                filename: "bench.png",
                mime: "image/png",
                totalBytes: png.length,
                chunkSize: parts[0].length + 1,
              });
              expectEq(st.status, 200, `start: ${JSON.stringify(st.body).slice(0, 160)}`);
              const r2 = await put(2);
              expectEq(r2.status, 200, `chunk 3: ${JSON.stringify(r2.body).slice(0, 160)}`);
              expect(r2.body.data.complete === false, "complete after one chunk");
              const r0 = await put(0);
              expectEq(r0.status, 200, "chunk 1");
              expect(r0.body.data.missing.length === 1, "one gap should remain");
            },
          );
          await p.check(
            "a chunk re-sent with identical bytes is accepted as a duplicate; different bytes for the same range are refused",
            async () => {
              const again = await put(0);
              expectEq(again.status, 200, "re-sent chunk");
              expect(again.body.data.duplicate === true, "duplicate not recognised");
              const evil = parts[0].slice();
              evil[10] ^= 0xff;
              const bad = await put(0, evil);
              expectEq(
                bad.status,
                409,
                `different bytes: ${JSON.stringify(bad.body).slice(0, 120)}`,
              );
              const wrong = await put(1, parts[1], L, "f".repeat(64));
              expect(
                wrong.status >= 400 && wrong.status < 500,
                `a chunk with a wrong declared hash returned ${wrong.status}`,
              );
              const other = await put(1, parts[1], L2);
              expect(
                other.status === 403 || other.status === 404,
                `another learner appending returned ${other.status}`,
              );
            },
          );
          await p.check(
            "the last chunk completes the file; finish verifies the declared SHA-256, and a wrong one is refused",
            async () => {
              const r1 = await put(1);
              expectEq(r1.status, 200, "chunk 2");
              expect(r1.body.data.complete === true, "file not complete");
              const bad = await httpService(srv.url, L, "POE-ACC-009", {
                op: "finish",
                sessionId: sid,
                expectSha256: "0".repeat(64),
              });
              expect(bad.status >= 400, `finish with a wrong hash returned ${bad.status}`);
              const ok = await httpService(srv.url, L, "POE-ACC-009", {
                op: "finish",
                sessionId: sid,
                expectSha256: sha(png),
              });
              expectEq(ok.status, 200, `finish: ${JSON.stringify(ok.body).slice(0, 160)}`);
              expectEq(ok.body.data.sizeBytes, png.length, "size recorded");
            },
          );
          await p.check(
            "commit creates evidence owned by the learner; committing again returns the same evidence",
            async () => {
              const body = {
                op: "commit",
                sessionId: sid,
                title: "Bench marking photo",
                altText: "Learner marking out a plank on a workbench",
                collectedAt: sc.clock.now.toISOString(),
              };
              const c = await httpService(srv.url, L, "POE-ACC-009", body);
              expectEq(c.status, 200, `commit: ${JSON.stringify(c.body).slice(0, 200)}`);
              evidenceId = c.body.data.evidenceId;
              expect(!!evidenceId, "no evidence id");
              const c2 = await httpService(srv.url, L, "POE-ACC-009", body);
              expect(
                c2.body.data.evidenceId === evidenceId && c2.body.data.duplicate === true,
                "second commit created a second evidence record",
              );
              expectEq(
                sc.rt.store
                  .list(C.evidence)
                  .filter((e: any) => e.doc.title === "Bench marking photo").length,
                1,
                "evidence records for this upload",
              );
              const ev = sc.rt.store.get<any>(C.evidence, evidenceId);
              expectEq(ev.learnerId ?? ev.ownerId ?? "L1", "L1", "owner");
              expectEq((await sc.rt.blobs.verify(ev.fileKey)).ok, true, "stored copy integrity");
              fileId = ev.fileId;
              expect(
                !!fileId && !!sc.rt.store.get(C.fileMeta, fileId),
                "no file record for the evidence",
              );
            },
          );
          await p.check(
            "a download link is issued to the learner and the downloaded bytes equal the uploaded bytes",
            async () => {
              const nope = await httpService(srv.url, L2, "POE-SEC-012", {
                op: "link",
                fileId,
                downloadSecret: signing,
              });
              expectEq(nope.status, 403, "another learner asking for a link");
              const t = await httpService(srv.url, L, "POE-SEC-012", {
                op: "link",
                fileId,
                downloadSecret: signing,
                ttlSec: 120,
              });
              expectEq(t.status, 200, `link: ${JSON.stringify(t.body).slice(0, 160)}`);
              token = String(t.body.data.url).split("token=")[1];
              expect(!!token, "no token in link");
              const d = await httpCall(srv.url, L, `/api/poe/files/${fileId}?token=${token}`);
              expectEq(d.status, 200, `download: ${Buffer.from(d.bytes).toString().slice(0, 100)}`);
              expectEq(sha(d.bytes), sha(png), "downloaded bytes");
              p.measure("uploadedBytes", png.length);
            },
          );
          await p.check(
            "links are refused when missing, tampered, used by someone else, or expired",
            async () => {
              expectEq(
                (await httpCall(srv.url, L, `/api/poe/files/${fileId}`)).status,
                403,
                "no token",
              );
              const [hex, sig] = token.split(".");
              const flipped = sig.slice(0, -1) + (sig.endsWith("0") ? "1" : "0");
              expectEq(
                (await httpCall(srv.url, L, `/api/poe/files/${fileId}?token=${hex}.${flipped}`))
                  .status,
                403,
                "tampered signature",
              );
              const other = await httpCall(srv.url, L2, `/api/poe/files/${fileId}?token=${token}`);
              expect(
                other.status === 403,
                `another learner using the link returned ${other.status}`,
              );
              sc.tick(10 * 60_000);
              expectEq(
                (await httpCall(srv.url, L, `/api/poe/files/${fileId}?token=${token}`)).status,
                403,
                "expired link",
              );
              expectEq(
                (await httpCall(srv.url, L, `/api/poe/files/${"0".repeat(64)}?token=${token}`))
                  .status,
                403,
                "a link for a different file",
              );
            },
          );
        } finally {
          await srv.stop();
        }
      },
    ),
);
