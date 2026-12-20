import { defineService } from "../../core/service";
import { expect, expectEq, expectRefused, runProbe, type ProbeReport } from "../../core/probe";
import { ACTORS, makeNoisePng, type Scratch } from "../../runtime/scratch";
import { C } from "../../runtime/collections";

const RAT = "Observed the task being completed to the standard and the evidence supports it";
/**
 * Integration test of assessor review. Follows one portfolio through the assessor's work: only the assigned assessor may decide or
 * return it, a decision is recorded once per criterion and corrected only by adding a revision that keeps the original, the decision
 * chain stays linked, a returned portfolio goes back to the learner with its reason and comes round to review again, and every step
 * leaves an audit entry and an event.
 */
export default defineService<Record<string, never>, ProbeReport>(
  {
    code: "POE-TST-009",
    name: "Integration-test assessor review",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (_i, ctx) =>
    runProbe(
      ctx,
      { code: "POE-TST-009", title: "Assessor review", profile: "smoke", scratch: { demo: true } },
      async (p, s) => {
        const sc = s as Scratch;
        const AS = ACTORS.assessor;
        const rec = (actor: any, criterionId: string, outcome = "competent", extra: object = {}) =>
          sc.call<any>(
            "POE-AUD-008",
            { op: "record", portfolioId: "P1", criterionId, outcome, rationale: RAT, ...extra },
            actor,
          );
        const trans = (actor: any, to: string, reason?: string) =>
          sc.call<any>("POE-CORE-010", { portfolioId: "P1", to, reason }, actor);
        const st = () => sc.rt.store.get<any>(C.portfolio, "P1").state;
        await p.check(
          "no decision can be recorded before the portfolio is submitted and under review",
          async () => {
            await expectRefused(() => rec(AS, "C1"), "a decision on an active portfolio");
            expectEq(sc.rt.store.count(C.decision), 0, "decisions stored");
          },
        );
        await p.check(
          "the learner submits and the assigned assessor A1 is the only one who can record decisions",
          async () => {
            await trans(ACTORS.learner, "submitted");
            await sc.settle();
            expectEq(st(), "under_review", "state");
            await expectRefused(() => rec(ACTORS.assessor2, "C1"), "an unassigned assessor", {
              status: 403,
            });
            await expectRefused(() => rec(ACTORS.learner, "C1"), "the learner");
            await expectRefused(() => rec(ACTORS.trainer, "C1"), "the trainer");
            expectEq(sc.rt.store.count(C.decision), 0, "decisions after refused attempts");
          },
        );
        let first: any;
        await p.check(
          "a decision is stamped by the server, linked to the chain, and cannot be recorded twice for the same criterion",
          async () => {
            first = (
              await rec(AS, "C1", "competent", {
                decidedBy: "someone-else",
                decidedAt: "2001-01-01T00:00:00Z",
              })
            ).decision;
            expectEq(
              [first.decidedBy, first.revision, first.status, first.decidedAt],
              ["A1", 1, "final", sc.clock.now.toISOString()],
              "server-stamped fields",
            );
            expect(/^0+$/.test(first.prevHash), "first decision should start the chain");
            await expectRefused(
              () => rec(AS, "C1", "not_yet_competent"),
              "recording the same criterion twice",
              { status: 409 },
            );
            await expectRefused(
              () => rec(AS, "C2", "excellent-ish"),
              "an outcome outside the scheme",
            );
            await expectRefused(
              () => rec(AS, "C2", "competent", { rationale: "ok" }),
              "a one-word rationale",
            );
            const second = (await rec(AS, "C2")).decision;
            expectEq(second.prevHash, first.hash, "second decision links to the first");
          },
        );
        await p.check(
          "a correction adds a revision that supersedes the original; the original is kept; only the author, a verifier or QA may correct",
          async () => {
            const bad = {
              op: "correct",
              decisionId: first.id,
              outcome: "not_yet_competent",
              rationale: "Re-examined: the measuring step is not shown in the photo",
              reason: "photo misread on first pass",
            };
            await expectRefused(
              () => sc.call("POE-AUD-008", bad, ACTORS.assessor2),
              "a different assessor correcting",
              { status: 403 },
            );
            await expectRefused(
              () => sc.call("POE-AUD-008", bad, ACTORS.learner),
              "the learner correcting",
            );
            await expectRefused(
              () => sc.call("POE-AUD-008", { ...bad, reason: "x" }, AS),
              "a correction without a reason",
            );
            const fixed = (await sc.call<any>("POE-AUD-008", bad, AS)).decision;
            expectEq(
              [fixed.revision, fixed.supersedes, fixed.status, fixed.correctionReason],
              [2, first.id, "final", bad.reason],
              "revision",
            );
            const orig = sc.rt.store.get<any>(C.decision, first.id);
            expectEq(
              [orig.status, orig.outcome],
              ["corrected", "competent"],
              "original kept with its first outcome",
            );
            await expectRefused(
              () => sc.call("POE-AUD-008", { ...bad, outcome: "competent" }, AS),
              "correcting an already superseded decision",
              { status: 409 },
            );
            const ins = await sc.call<any>(
              "POE-ADM-025",
              { op: "inspect", decisionId: fixed.id },
              ACTORS.admin,
            );
            expect(ins.hashLinksIntact === true, "chain links broken after a correction");
          },
        );
        await p.check(
          "returning the portfolio needs a reason and the assigned assessor; the learner reopens, resubmits and it comes round to review again",
          async () => {
            await expectRefused(() => trans(AS, "returned"), "returning without a reason");
            await expectRefused(
              () =>
                trans(
                  ACTORS.assessor2,
                  "returned",
                  "Please add a witness statement for criterion two",
                ),
              "an unassigned assessor returning it",
              { status: 403 },
            );
            await expectRefused(
              () => trans(ACTORS.learner, "returned", "I want it back please"),
              "the learner returning it",
            );
            await trans(AS, "returned", "Please add a witness statement for criterion two");
            expectEq(st(), "returned", "state");
            const h = sc.rt.store.get<any>(C.portfolio, "P1").stateHistory.at(-1);
            expectEq(
              [h.to, h.by, h.reason],
              ["returned", "A1", "Please add a witness statement for criterion two"],
              "history entry",
            );
            await expectRefused(() => rec(AS, "C3"), "deciding while the portfolio is returned");
            await trans(ACTORS.learner, "active");
            await expectRefused(
              () => trans(ACTORS.learner, "submitted"),
              "resubmitting before the readiness items are cleared",
              { status: 409 },
            );
            await sc.call(
              "POE-EVID-001",
              {
                portfolioId: "P1",
                title: "Witness statement and cutting photo",
                filename: "cut.png",
                mime: "image/png",
                bytes: await makeNoisePng(640, 480, 21, 8),
                altText: "Learner cutting a plank to a marked line with a handsaw",
                criterionIds: ["C2", "C3", "C4"],
                collectedAt: sc.clock.now.toISOString(),
              },
              ACTORS.learner,
            );
            await expectRefused(
              () =>
                sc.call(
                  "POE-SUB-005",
                  { op: "sign", portfolioId: "P1", ownWork: true },
                  ACTORS.learner2,
                ),
              "another learner signing the declaration",
              { status: 403 },
            );
            await sc.call(
              "POE-SUB-005",
              { op: "sign", portfolioId: "P1", ownWork: true },
              ACTORS.learner,
            );
            await sc.call("POE-AUTO-010", { portfolioId: "P1", debounceSec: 0 }, ACTORS.admin);
            await trans(ACTORS.learner, "submitted");
            await sc.settle();
            expectEq(st(), "under_review", "state after resubmission");
            expectEq(
              sc.rt.store.get<any>(C.portfolio, "P1").assessorId,
              "A1",
              "assessor after resubmission",
            );
            expect(sc.rt.store.count(C.decision) === 3, "earlier decisions were lost on return");
            expectEq(
              sc.rt.store
                .list<any>(C.review)
                .filter((r) => r.doc.portfolioId === "P1")
                .map((r) => r.doc.status)
                .sort(),
              ["complete", "open"],
              "review statuses: the returned round is closed and the resubmission has its own open review",
            );
          },
        );
        await p.check("every step is in the audit chain and the event stream", async () => {
          const acts = sc.rt.store
            .list<any>("audit.chain")
            .map((x) => x.doc.payload?.action)
            .filter(Boolean);
          for (const a of ["decision.recorded", "decision.corrected"])
            expect(acts.includes(a), `no audit entry for ${a}`);
          const types = sc.rt.bus.since(0, 500).map((e) => e.type);
          for (const t of ["decision.recorded", "portfolio.returned", "portfolio.under_review"])
            expect(types.includes(t), `no event ${t}`);
          const v = await sc.call<any>("POE-AUD-018", { op: "verify" }, ACTORS.admin);
          expect((v.ok ?? v.valid) !== false, "audit chain broken");
        });
      },
    ),
);
