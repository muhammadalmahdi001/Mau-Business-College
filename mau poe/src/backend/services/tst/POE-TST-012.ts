import { defineService } from "../../core/service";
import { expect, expectEq, expectRefused, runProbe, type ProbeReport } from "../../core/probe";
import {
  ACTORS,
  configureIntegration,
  mockHttp,
  submitDemo,
  type Scratch,
} from "../../runtime/scratch";
import { C } from "../../runtime/collections";

/**
 * Integration test of Virtual Business Lab evidence ingestion against a mock lab API on a real loopback socket. Completed lab
 * activities become candidate evidence marked as simulated, each exactly once however often the pull is repeated; malformed items
 * are skipped with a reason instead of failing the run or being invented; a failing lab changes nothing; and portfolios that are
 * no longer open to the learner receive nothing. The real lab is not contacted, so this proves the exchange, not the lab's behaviour.
 */
export default defineService<Record<string, never>, ProbeReport>(
  {
    code: "POE-TST-012",
    name: "Integration-test VBL evidence ingestion",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (_i, ctx) =>
    runProbe(
      ctx,
      {
        code: "POE-TST-012",
        title: "VBL evidence ingestion (mock lab)",
        profile: "smoke",
        scratch: { demo: true },
      },
      async (p, s) => {
        const sc = s as Scratch;
        const act = (id: string, extra: object = {}) => ({
          id,
          title: `Simulated market day ${id}`,
          completedAt: "2026-10-20T10:00:00Z",
          score: 78,
          url: `https://lab.example.test/a/${id}`,
          criterionIds: ["C2"],
          ...extra,
        });
        let items: any[] = [];
        let fail = false;
        const lab = await mockHttp((r) =>
          fail
            ? { status: 500, body: { error: "down" } }
            : r.path.endsWith("/activities")
              ? { body: { items } }
              : { status: 404, body: {} },
        );
        const pull = (input: object = {}) => sc.call<any>("POE-INT-009", input, ACTORS.admin);
        const vbl = () =>
          sc.rt.store.list<any>(C.evidence, (e) => e.source === "vbl").map((x) => x.doc);
        try {
          await p.check(
            "an unconfigured lab is reported, not silently ignored, and nothing is created",
            async () => {
              const e = await expectRefused(() => pull(), "pulling with no lab configured");
              expect(
                /NOT_CONFIGURED|not configured/i.test(e.code + e.message),
                `${e.code}: ${e.message}`,
              );
              expectEq(vbl().length, 0, "evidence created");
            },
          );
          await p.check(
            "completed activities become candidate evidence marked simulated, keyed by the learner's registration number",
            async () => {
              configureIntegration(sc, "vbl", lab.url);
              items = [act("A-1"), act("A-2", { criterionIds: ["C3", "C4"] })];
              const r = await pull();
              expectEq([r.created, r.unchanged, r.skipped.length], [2, 0, 0], "first pull");
              const q = lab.reqs[0];
              expect(
                q.query.get("registrationNo") === "R-1" && q.query.get("status") === "completed",
                `lab query: ${q.query}`,
              );
              const ev = vbl();
              expectEq(ev.length, 2, "evidence records");
              for (const e of ev) {
                expect(
                  e.simulated === true &&
                    e.status === "submitted" &&
                    e.learnerId === "L1" &&
                    e.portfolioId === "P1",
                  `evidence flags: ${JSON.stringify({ s: e.simulated, st: e.status, l: e.learnerId })}`,
                );
                expectEq(e.sizeBytes, 0, "no file is copied");
              }
              expectEq(
                ev.map((e) => e.criterionIds).sort(),
                [["C2"], ["C3", "C4"]],
                "mapped criteria",
              );
              expectEq(
                ev.find((e) => e.meta.activityId === "A-1").meta.score,
                78,
                "lab score kept as a reference",
              );
            },
          );
          await p.check(
            "repeating the pull, or the lab repeating an activity within one response, creates no duplicates",
            async () => {
              const again = await pull();
              expectEq([again.created, again.unchanged], [0, 2], "repeat pull");
              items = [act("A-1"), act("A-1"), act("A-3")];
              const r = await pull();
              expectEq([r.created, r.unchanged], [1, 2], "pull with a repeated activity");
              expectEq(vbl().length, 3, "evidence records");
              expectEq(new Set(vbl().map((e) => e.meta.activityId)).size, 3, "distinct activities");
            },
          );
          await p.check(
            "malformed activities are skipped with a reason; the rest of the pull still succeeds",
            async () => {
              items = [
                act("A-4", { title: "" }),
                { title: "No id", completedAt: "2026-10-20T10:00:00Z" },
                act("A-5", { completedAt: "not a date" }),
                act("A-6"),
              ];
              const before = vbl().length;
              const r = await pull().catch((e) => ({ threw: e }));
              expect(
                !(r as any).threw,
                `a malformed activity failed the whole pull: ${(r as any).threw?.message}`,
              );
              const out = r as any;
              expectEq(out.created, 1, "created");
              expectEq(
                out.skipped.map((x: any) => x.activityId).sort(),
                ["(none)", "A-4", "A-5"],
                "skipped activities",
              );
              expect(
                out.skipped.every((x: any) => x.reason.length > 3),
                "a skipped item has no reason",
              );
              expectEq(vbl().length - before, 1, "evidence added");
            },
          );
          await p.check("a failing lab fails the pull visibly and changes nothing", async () => {
            const before = vbl().length;
            fail = true;
            items = [act("A-7")];
            await expectRefused(() => pull(), "pulling while the lab is down", {
              status: 502,
              code: "SYNC_FAILED",
            });
            fail = false;
            expectEq(vbl().length, before, "evidence added while the lab was down");
          });
          await p.check(
            "a portfolio that has been submitted receives nothing, so a submitted snapshot is never changed",
            async () => {
              await submitDemo(sc);
              await sc.settle();
              items = [act("A-8")];
              const before = vbl().length;
              const r = await pull();
              expectEq([r.created, r.unchanged], [0, 0], "pull for a portfolio under review");
              expectEq(vbl().length, before, "evidence added after submission");
            },
          );
        } finally {
          await lab.close();
        }
      },
    ),
);
