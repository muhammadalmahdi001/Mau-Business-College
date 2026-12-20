import { defineService } from "../../core/service";
import { expect, expectEq, runProbe, type ProbeReport } from "../../core/probe";
import {
  A,
  ACTORS,
  httpCall,
  httpService,
  makeNoisePng,
  submitDemo,
  type Scratch,
} from "../../runtime/scratch";
import { C } from "../../runtime/collections";

/**
 * Test that one learner cannot reach another learner's private portfolio, run against the real HTTP endpoints with real identities.
 * Learner L2 (and an anonymous caller, and a caller with a forged identity header on a server that does not accept one) tries every
 * way in that the API offers: reading decisions and evidence history, asking for a download link, using L1's link, resuming L1's
 * upload, changing the portfolio's state, and watching the event stream. Each attempt must be refused or return nothing about L1;
 * the same calls by L1 must work, so the refusals are not just a broken endpoint.
 */
export default defineService<Record<string, never>, ProbeReport>(
  {
    code: "POE-TST-015",
    name: "Test that one learner cannot access another learner's private portfolio",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (_i, ctx) =>
    runProbe(
      ctx,
      {
        code: "POE-TST-015",
        title: "Cross-learner access over HTTP",
        profile: "smoke",
        scratch: { demo: true, devActor: true },
      },
      async (p, s) => {
        const sc = s as Scratch;
        const srv = await sc.listen();
        const L1 = ACTORS.learner,
          L2 = ACTORS.learner2;
        const secret = Buffer.from(sc.app.signingKey).toString("hex");
        try {
          sc.rt.store.put(C.person, "L2", {
            id: "L2",
            kind: "student",
            name: "Second Learner",
            roles: ["student"],
            registrationNo: "R-2",
          });
          const hijack = await httpService(srv.url, L2, "POE-CORE-010", {
            portfolioId: "P1",
            to: "submitted",
          });
          /* while the portfolio is still active: a transition that IS valid for its owner */ const stateAfterHijack =
            sc.rt.store.get<any>(C.portfolio, "P1").state;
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
          const fileId = sc.rt.store.get<any>(C.evidence, "E1").fileId as string;
          const svc = (a: any, code: string, input: unknown) =>
            httpService(srv.url, a, code, input);
          const refused = (r: { status: number }, what: string) =>
            expect(
              r.status === 403 || r.status === 404 || r.status === 422,
              `${what}: expected a refusal but got HTTP ${r.status}`,
            );
          await p.check(
            "control: the owner can read her own decisions, evidence history and download link",
            async () => {
              expectEq(
                (await svc(L1, "POE-AUD-008", { op: "history", portfolioId: "P1" })).status,
                200,
                "own decisions",
              );
              expectEq(
                (await svc(L1, "POE-AUD-002", { op: "history", evidenceId: "E1" })).status,
                200,
                "own evidence history",
              );
              const l = await svc(L1, "POE-SEC-012", {
                op: "link",
                fileId,
                downloadSecret: secret,
              });
              expectEq(l.status, 200, `own link: ${JSON.stringify(l.body).slice(0, 120)}`);
              const dl = await httpCall(srv.url, L1, l.body.data.url);
              expectEq(dl.status, 200, "own download");
              expect(dl.bytes.length > 100, "empty download");
            },
          );
          await p.check(
            "another learner is refused another learner's decisions, evidence history and download link",
            async () => {
              refused(
                await svc(L2, "POE-AUD-008", { op: "history", portfolioId: "P1" }),
                "decisions of another learner",
              );
              refused(
                await svc(L2, "POE-AUD-002", { op: "history", evidenceId: "E1" }),
                "evidence history of another learner",
              );
              refused(
                await svc(L2, "POE-SEC-012", { op: "link", fileId, downloadSecret: secret }),
                "download link for another learner",
              );
              refused(
                await svc(L2, "POE-SEC-012", {
                  op: "store",
                  portfolioId: "P1",
                  filename: "x.png",
                  mime: "image/png",
                  bytes: await makeNoisePng(640, 480, 3, 4),
                }),
                "uploading into another learner portfolio",
              );
              refused(hijack, "submitting another learner portfolio");
              expectEq(
                stateAfterHijack,
                "active",
                "portfolio state after another learner tried to submit it",
              );
              refused(
                await svc(L2, "POE-AUTO-010", { portfolioId: "P1" }),
                "readiness of another learner portfolio",
              );
              expectEq(
                sc.rt.store.get<any>(C.portfolio, "P1").state,
                "under_review",
                "portfolio state after the attempts",
              );
            },
          );
          await p.check(
            "a download link issued to the owner is useless to anyone else, and nothing is downloadable without one",
            async () => {
              const link = String(
                (await svc(L1, "POE-SEC-012", { op: "link", fileId, downloadSecret: secret })).body
                  .data.url,
              );
              const stolen = await httpCall(srv.url, L2, link);
              expectEq(stolen.status, 403, "someone else using the link");
              expect(stolen.bytes.length < 300, "bytes were returned with the refusal");
              expectEq((await fetch(srv.url + link)).status, 401, "the link with no identity");
              expectEq(
                (await httpCall(srv.url, L2, `/api/poe/files/${fileId}`)).status,
                403,
                "download with no token",
              );
            },
          );
          await p.check(
            "another learner cannot resume or finish the owner's upload session",
            async () => {
              const st = await svc(L1, "POE-ACC-009", {
                op: "start",
                id: "UPL-TST015",
                portfolioId: "P1",
                filename: "a.png",
                mime: "image/png",
                totalBytes: 1000,
              });
              expect(
                st.status === 200 || st.status === 409,
                `start: ${st.status} ${JSON.stringify(st.body).slice(0, 100)}`,
              );
              if (st.status === 200) {
                refused(
                  await svc(L2, "POE-ACC-009", { op: "status", sessionId: "UPL-TST015" }),
                  "status of another learner upload",
                );
                refused(
                  await svc(L2, "POE-ACC-009", { op: "abort", sessionId: "UPL-TST015" }),
                  "aborting another learner upload",
                );
                refused(
                  await svc(L2, "POE-ACC-009", {
                    op: "start",
                    id: "UPL-TST015",
                    portfolioId: "P1",
                    filename: "b.png",
                    mime: "image/png",
                    totalBytes: 10,
                  }),
                  "taking over another learner upload id",
                );
              } else p.note("the session already existed; only the refusal checks were skipped");
            },
          );
          await p.check(
            "the event stream shows each learner only events about herself",
            async () => {
              const mine = await httpCall(srv.url, L1, "/api/poe/events?since=0");
              const theirs = await httpCall(srv.url, L2, "/api/poe/events?since=0");
              expectEq(mine.status, 200, "owner events");
              expect(
                mine.body.events.some((e: any) => e.data?.learnerId === "L1"),
                "the owner sees nothing about herself",
              );
              expectEq(
                theirs.body.events.filter(
                  (e: any) => JSON.stringify(e).includes('"L1"') && e.data?.learnerId !== "L2",
                ).length,
                0,
                "events about L1 delivered to L2",
              );
              expect(
                !JSON.stringify(theirs.body).includes("bench"),
                "file names leaked into the other learner stream",
              );
            },
          );
          await p.check(
            "no identity, a forged header on a server that does not accept one, and a bad token are all refused",
            async () => {
              expectEq(
                (
                  await fetch(srv.url + "/api/poe/services/POE-AUD-008", {
                    method: "POST",
                    body: "{}",
                    headers: { "content-type": "application/json" },
                  })
                ).status,
                401,
                "anonymous service call",
              );
              const prod =
                (await sc.app.close) &&
                (await (async () => {
                  const { createScratch } = await import("../../runtime/scratch");
                  return createScratch({ demo: true, devActor: false });
                })());
              const ps = await prod.listen();
              try {
                expectEq(
                  (await httpCall(ps.url, A("L1", "student", "system_admin"), "/api/poe/me"))
                    .status,
                  401,
                  "forged identity header when not enabled",
                );
                expectEq(
                  (
                    await fetch(ps.url + "/api/poe/me", {
                      headers: { authorization: "Bearer not-a-real-token" },
                    })
                  ).status,
                  401,
                  "bad bearer token",
                );
              } finally {
                await ps.stop();
                prod.close();
              }
            },
          );
        } finally {
          await srv.stop();
        }
      },
    ),
);
