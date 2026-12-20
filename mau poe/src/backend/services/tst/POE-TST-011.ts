import { defineService } from "../../core/service";
import { expect, expectEq, expectRefused, runProbe, type ProbeReport } from "../../core/probe";
import {
  A,
  ACTORS,
  configureIntegration,
  mockHttp,
  submitDemo,
  verifyDemo,
  type Scratch,
} from "../../runtime/scratch";

/**
 * Integration test of gradebook synchronization against a mock gradebook on a real loopback socket. Only verified outcomes are
 * queued; each post carries an Idempotency-Key and the registration number; a server error is retried after a back-off with the SAME
 * key; a repeat of a post the gradebook already has (409) counts as delivered; a rejection is dead-lettered and can be requeued; a
 * corrected decision produces a new post; and nothing is sent when the integration is not configured. The real gradebook is not
 * contacted, so this proves the exchange, not the host system's behaviour (see POE-TST-026 for host regression).
 */
export default defineService<Record<string, never>, ProbeReport>(
  {
    code: "POE-TST-011",
    name: "Integration-test gradebook synchronization",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (_i, ctx) =>
    runProbe(
      ctx,
      {
        code: "POE-TST-011",
        title: "Gradebook synchronization (mock gradebook)",
        profile: "smoke",
        scratch: { demo: true },
      },
      async (p, s) => {
        const sc = s as Scratch;
        let mode: "ok" | "error" | "duplicate" | "reject" = "ok";
        let n = 0;
        const gb = await mockHttp((r) => {
          if (r.method !== "POST" || !r.path.endsWith("/grades")) return { status: 404, body: {} };
          n++;
          if (mode === "error") return { status: 503, body: { error: "maintenance" } };
          if (mode === "duplicate") return { status: 409, body: { id: "G-existing" } };
          if (mode === "reject")
            return { status: 422, body: { error: "unknown registration number" } };
          return { status: 201, body: { id: `G-${n}` } };
        });
        const ia = (code: string, input: unknown) => sc.call<any>(code, input, ACTORS.admin);
        try {
          await p.check(
            "decisions on a portfolio still under review queue nothing and send nothing",
            async () => {
              await submitDemo(sc);
              await sc.settle();
              for (const c of ["C1", "C2", "C3", "C4"])
                await sc.call(
                  "POE-AUD-008",
                  {
                    op: "record",
                    portfolioId: "P1",
                    criterionId: c,
                    outcome: "competent",
                    rationale:
                      "Observed the task being completed to the standard and the evidence supports it",
                  },
                  ACTORS.assessor,
                );
              expectEq(
                (await ia("POE-INT-005", { op: "enqueue" })).enqueued,
                0,
                "posts queued for a portfolio still under review",
              );
              expectEq(gb.reqs.length, 0, "requests received");
            },
          );
          await p.check(
            "decisions on a portfolio that is not yet verified are never queued (provisional is not official)",
            async () => {
              configureIntegration(sc, "gradebook", gb.url);
              expectEq(
                (await ia("POE-INT-005", { op: "enqueue" })).enqueued,
                0,
                "queued while under review",
              );
              expectEq((await ia("POE-INT-005", { op: "flush" })).attempted, 0, "attempted");
              expectEq(gb.reqs.length, 0, "requests received");
            },
          );
          await p.check(
            "after verification one post is queued per result, idempotently, and carries the registration number and outcome",
            async () => {
              await sc.call("POE-CORE-010", { portfolioId: "P1", to: "verified" }, ACTORS.verifier);
              await sc.settle();
              expectEq((await ia("POE-INT-005", { op: "enqueue" })).enqueued, 1, "posts queued");
              expectEq(
                (await ia("POE-INT-005", { op: "enqueue" })).enqueued,
                0,
                "posts queued by a repeated enqueue",
              );
              expectEq((await ia("POE-INT-005", { op: "status" })).pending, 1, "pending");
            },
          );
          await p.check(
            "a server error is retried only after the back-off, with the same idempotency key",
            async () => {
              mode = "error";
              const f1 = await ia("POE-INT-005", { op: "flush" });
              expectEq([f1.attempted, f1.failed, f1.sent], [1, 1, 0], "first flush");
              expectEq(
                (await ia("POE-INT-005", { op: "flush" })).attempted,
                0,
                "attempts before the back-off ends",
              );
              sc.tick(3 * 60_000);
              mode = "ok";
              const f2 = await ia("POE-INT-005", { op: "flush" });
              expectEq([f2.attempted, f2.sent], [1, 1], "second flush");
              expectEq(gb.reqs.length, 2, "requests");
              const [a, b] = gb.reqs;
              expect(
                !!a.headers["idempotency-key"] &&
                  a.headers["idempotency-key"] === b.headers["idempotency-key"],
                "the retry used a different idempotency key",
              );
              expect(
                a.body.registrationNo === "R-1" && a.body.outcome === "competent",
                `post body: ${JSON.stringify(a.body)}`,
              );
              expectEq(a.body.source, "poe", "source");
              expectEq((await ia("POE-INT-005", { op: "status" })).sent, 1, "sent");
            },
          );
          await p.check(
            "a verified result cannot be revised by the assessor who made it; an independent verifier revises it, which queues a new post",
            async () => {
              await expectRefused(
                () =>
                  sc.call(
                    "POE-AUD-008",
                    {
                      op: "correct",
                      decisionId: "D-0000004",
                      outcome: "not_yet_competent",
                      rationale: "Changing my own verified decision afterwards",
                      reason: "I changed my mind about it later",
                    },
                    ACTORS.assessor,
                  ),
                "the assessor revising a verified decision",
                { status: 403 },
              );
            },
          );
          await p.check(
            "a post the gradebook already has (409) counts as delivered and creates no second grade",
            async () => {
              await sc.call(
                "POE-AUD-008",
                {
                  op: "correct",
                  decisionId: "D-0000004",
                  outcome: "not_yet_competent",
                  rationale: "Re-moderated: safety observation was not demonstrated",
                  reason: "moderation found the safety criterion unevidenced",
                },
                ACTORS.verifier,
              );
              expectEq(
                (await ia("POE-INT-005", { op: "enqueue" })).enqueued,
                1,
                "a corrected decision queues a new post",
              );
              mode = "duplicate";
              const f = await ia("POE-INT-005", { op: "flush" });
              expectEq([f.attempted, f.sent], [1, 1], "duplicate flush");
              expectEq((await ia("POE-INT-005", { op: "status" })).sent, 2, "sent posts");
              const last = gb.reqs.at(-1)!;
              expect(
                last.body.outcome === "not_yet_competent",
                `corrected outcome was not sent: ${JSON.stringify(last.body)}`,
              );
            },
          );
          await p.check(
            "a rejection is dead-lettered with its reason, is not retried, and can be requeued by an administrator",
            async () => {
              await sc.call(
                "POE-AUD-008",
                {
                  op: "correct",
                  decisionId: "D-0000005",
                  outcome: "competent",
                  rationale: "Safety demonstrated in the second observation",
                  reason: "second observation evidence accepted on appeal",
                },
                A("QA1", "qa_officer"),
              );
              expectEq(
                (await ia("POE-INT-005", { op: "enqueue" })).enqueued,
                1,
                "a second correction queues a third post",
              );
              mode = "reject";
              const f = await ia("POE-INT-005", { op: "flush" });
              expect(f.dead === 1, `expected one dead-lettered post, got ${JSON.stringify(f)}`);
              const st = await ia("POE-INT-005", { op: "status" });
              expectEq(st.dead, 1, "dead");
              sc.tick(24 * 3600_000);
              expectEq(
                (await ia("POE-INT-005", { op: "flush" })).attempted,
                0,
                "dead posts are not retried",
              );
              const dead = sc.rt.store
                .list<any>("integration.gradebook")
                .find((x) => x.doc.status === "dead")!;
              expect(
                /unknown registration/.test(dead.doc.lastError ?? "") || !!dead.doc.lastError,
                "no failure reason recorded",
              );
              await expectRefused(
                () => ia("POE-INT-005", { op: "requeue", id: "GP-nonexistent" }),
                "requeueing an unknown post",
              );
              await ia("POE-INT-005", { op: "requeue", id: dead.id });
              mode = "ok";
              expectEq((await ia("POE-INT-005", { op: "flush" })).sent, 1, "sent after requeue");
            },
          );
        } finally {
          await gb.close();
        }
      },
    ),
);
