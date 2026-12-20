import { defineService } from "../../core/service";
import { expect, expectEq, expectRefused, runProbe, type ProbeReport } from "../../core/probe";
import { ACTORS, createScratch, makeNoisePng, type Scratch } from "../../runtime/scratch";
import { C } from "../../runtime/collections";

/**
 * Integration test of portfolio submission. Runs the whole path the way the application does: the owner submits, the automation rule
 * assigns an assessor and opens a review, the history and events record it in order, and the portfolio is then closed to new evidence.
 * It also proves what must NOT happen: another learner or a trainer submitting, a double submission, two simultaneous submissions both
 * winning, and a submission being lost when no assessor is available.
 */
export default defineService<Record<string, never>, ProbeReport>(
  {
    code: "POE-TST-008",
    name: "Integration-test portfolio submissions",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (_i, ctx) =>
    runProbe(
      ctx,
      {
        code: "POE-TST-008",
        title: "Portfolio submissions",
        profile: "smoke",
        scratch: { demo: true },
      },
      async (p, s) => {
        const sc = s as Scratch;
        const L = ACTORS.learner;
        const state = () => sc.rt.store.get<any>(C.portfolio, "P1").state;
        const submit = (actor = L, extra: object = {}) =>
          sc.call<any>("POE-CORE-010", { portfolioId: "P1", to: "submitted", ...extra }, actor);
        await p.check(
          "another learner and a trainer cannot submit the portfolio; it stays active and nothing is published",
          async () => {
            const ev0 = sc.rt.bus.lastSeq();
            await expectRefused(() => submit(ACTORS.learner2), "another learner submitting");
            await expectRefused(
              () => submit(ACTORS.trainer),
              "a trainer submitting for the learner",
              { status: 403 },
            );
            await expectRefused(() => submit(ACTORS.assessor), "an assessor submitting", {
              status: 403,
            });
            expectEq(state(), "active", "portfolio state");
            expectEq(
              sc.rt.bus.since(ev0, 100).filter((e) => e.type.startsWith("portfolio.")).length,
              0,
              "portfolio events published by refused attempts",
            );
          },
        );
        await p.check(
          "two simultaneous submissions from the owner: exactly one succeeds, the other is refused",
          async () => {
            const v = sc.rt.store.version(C.portfolio, "P1");
            const r = await Promise.allSettled([
              submit(L, { expectedVersion: v }),
              submit(L, { expectedVersion: v }),
            ]);
            expectEq(r.filter((x) => x.status === "fulfilled").length, 1, "successful submissions");
            const bad = r.find((x) => x.status === "rejected") as PromiseRejectedResult;
            expect(bad.reason?.status === 409, `loser was refused with ${bad.reason?.status}`);
            expectEq(
              sc.rt.store
                .get<any>(C.portfolio, "P1")
                .stateHistory.filter((h: any) => h.to === "submitted").length,
              1,
              "submitted entries in the history",
            );
          },
        );
        await p.check(
          "automation assigns an assessor and opens one review; history, events and due date are recorded in order",
          async () => {
            await sc.settle();
            const port = sc.rt.store.get<any>(C.portfolio, "P1");
            expectEq(port.state, "under_review", "state after automation");
            expectEq(port.assessorId, "A1", "assigned assessor");
            expectEq(
              port.stateHistory.map((h: any) => `${h.from}>${h.to}:${h.by}`),
              ["active>submitted:L1", "submitted>under_review:system:automation"],
              "history",
            );
            expect(!!port.submittedAt, "no submission time");
            const reviews = sc.rt.store
              .list<any>(C.review)
              .filter((r) => r.doc.portfolioId === "P1");
            expectEq(reviews.length, 1, "reviews opened");
            expectEq(
              [reviews[0].doc.status, reviews[0].doc.assessorId, reviews[0].doc.escalationLevel],
              ["open", "A1", 0],
              "review",
            );
            expect(
              Date.parse(reviews[0].doc.dueAt) > Date.parse(reviews[0].doc.assignedAt),
              "due date is not after the assignment",
            );
            const types = sc.rt.bus
              .since(0, 500)
              .map((e) => e.type)
              .filter((t) =>
                ["portfolio.submitted", "review.assigned", "portfolio.under_review"].includes(t),
              );
            expectEq(
              types,
              ["portfolio.submitted", "review.assigned", "portfolio.under_review"],
              "events in order",
            );
          },
        );
        await p.check(
          "a second submission is refused and creates no second review; evidence can no longer be added",
          async () => {
            await expectRefused(() => submit(), "submitting again", { status: 409 });
            await sc.settle();
            expectEq(
              sc.rt.store.list<any>(C.review).filter((r) => r.doc.portfolioId === "P1").length,
              1,
              "reviews after the second attempt",
            );
            await expectRefused(
              () =>
                sc.call(
                  "POE-EVID-001",
                  {
                    portfolioId: "P1",
                    title: "Late photo",
                    filename: "late.png",
                    mime: "image/png",
                    bytes: new Uint8Array(20),
                    altText: "late",
                    collectedAt: sc.clock.now.toISOString(),
                  },
                  L,
                ),
              "adding evidence after submission",
              { status: 409 },
            );
          },
        );
        await p.check(
          "when no assessor is available the submission is kept as submitted and recoverable by an administrator",
          async () => {
            const w = await createScratch({ demo: true });
            try {
              const a1 = w.rt.store.get<any>(C.staff, "A1");
              w.rt.store.put(C.staff, "A1", { ...a1, active: false });
              await w.call("POE-CORE-010", { portfolioId: "P1", to: "submitted" }, L);
              await w.settle();
              const port = w.rt.store.get<any>(C.portfolio, "P1");
              expectEq(port.state, "submitted", "state with no assessor");
              expectEq(w.rt.store.count(C.review), 0, "reviews with no assessor");
              expect(
                port.stateHistory.some((h: any) => h.to === "submitted"),
                "submission lost from history",
              );
              w.rt.store.put(C.staff, "A1", {
                ...w.rt.store.get<any>(C.staff, "A1"),
                active: true,
              });
              w.tick(2 * 3600_000);
              await w.settle();
              const after = w.rt.store.get<any>(C.portfolio, "P1");
              expectEq(after.state, "submitted", "a waiting submission is not retried by itself");
              p.note(
                "LIMITATION: a submission that found no assessor is not retried automatically when one becomes available; an administrator re-runs allocation (POE-AUTO-003), which this check exercises.",
              );
              await w.call("POE-AUTO-003", { portfolioId: "P1" }, ACTORS.admin);
              await w.settle();
              expectEq(
                w.rt.store.get<any>(C.portfolio, "P1").state,
                "under_review",
                "state after an administrator re-ran allocation",
              );
              expectEq(w.rt.store.count(C.review), 1, "reviews after recovery");
            } finally {
              w.close();
            }
          },
        );
      },
    ),
);
