import { defineService } from "../../core/service";
import { expect, expectEq, expectRefused, runProbe, type ProbeReport } from "../../core/probe";
import { A, ACTORS, submitDemo, type Scratch } from "../../runtime/scratch";
import { C } from "../../runtime/collections";

const RAT = "Observed the task being completed to the standard and the evidence supports it";
/**
 * Integration test of internal verification. Carries one portfolio from assessment to verification the way the application does and
 * proves the safeguards: nothing is verified before every required criterion has a decision, the verifier must be independent of the
 * assessor and the learner, only a verifier may verify, a verified portfolio is closed to the assessor, decisions stay in a linked
 * chain, and the verification history built from the real events is independent throughout (and flags a self-verification).
 */
export default defineService<Record<string, never>, ProbeReport>(
  {
    code: "POE-TST-010",
    name: "Integration-test internal verification",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (_i, ctx) =>
    runProbe(
      ctx,
      {
        code: "POE-TST-010",
        title: "Internal verification",
        profile: "smoke",
        scratch: { demo: true },
      },
      async (p, s) => {
        const sc = s as Scratch;
        const AS = ACTORS.assessor;
        const V = ACTORS.verifier;
        const verify = (actor: any) =>
          sc.call<any>("POE-CORE-010", { portfolioId: "P1", to: "verified" }, actor);
        const st = () => sc.rt.store.get<any>(C.portfolio, "P1").state;
        const rec = (c: string, outcome = "competent") =>
          sc.call<any>(
            "POE-AUD-008",
            { op: "record", portfolioId: "P1", criterionId: c, outcome, rationale: RAT },
            AS,
          );
        await p.check(
          "nothing is verified before the assessor has decided every required criterion",
          async () => {
            await submitDemo(sc);
            await sc.settle();
            expectEq(st(), "under_review", "state");
            const e1 = await expectRefused(() => verify(V), "verifying with no decisions", {
              status: 409,
            });
            expect(/no decisions/.test(e1.message), `message: ${e1.message}`);
            await rec("C1");
            await rec("C2");
            const e2 = await expectRefused(
              () => verify(V),
              "verifying with two of four criteria decided",
              { status: 409 },
            );
            expect(
              /C3/.test(e2.message) && /C4/.test(e2.message),
              `message should name the undecided criteria: ${e2.message}`,
            );
            expectEq(st(), "under_review", "state after refusals");
          },
        );
        await p.check(
          "only an independent verifier can verify: not the learner, trainer, assessor, nor a verifier who is also the assessor",
          async () => {
            await rec("C3");
            await rec("C4", "not_yet_competent");
            for (const [who, a] of [
              ["the learner", ACTORS.learner],
              ["the trainer", ACTORS.trainer],
              ["the assessor", AS],
              ["an external assessor", A("X1", "external_assessor")],
            ] as const)
              await expectRefused(() => verify(a), `${who} verifying`, { status: 403 });
            const both = A("A1", "internal_assessor", "internal_verifier");
            const e = await expectRefused(
              () => verify(both),
              "the assessor holding a verifier role verifying their own assessment",
            );
            expect(/independent/.test(e.message), `message: ${e.message}`);
            expectEq(st(), "under_review", "state");
          },
        );
        await p.check(
          "the verifier approval rules: critical findings block, open findings need a documented reason, the assessor cannot approve",
          async () => {
            const portfolio = { id: "P1", assessorId: "A1", learnerId: "L1" };
            const call = (input: any, a = V) =>
              sc.call<any>("POE-VER-015", { portfolio, ...input }, a);
            await expectRefused(
              () => call({ outcome: "approve", findingsOpen: 1, criticalFindingsOpen: 1 }),
              "approving with a critical finding",
            );
            await expectRefused(
              () => call({ outcome: "approve", findingsOpen: 2, criticalFindingsOpen: 0 }),
              "approving with open findings and no reason",
            );
            await expectRefused(
              () => call({ outcome: "return", findingsOpen: 0, criticalFindingsOpen: 0 }),
              "returning with no reason",
            );
            expectEq(
              (await call({ outcome: "approve", findingsOpen: 0, criticalFindingsOpen: 0 }))
                .decision.by,
              "V1",
              "clean approval",
            );
            await expectRefused(
              () =>
                sc.call(
                  "POE-VER-015",
                  { portfolio, outcome: "approve", findingsOpen: 0, criticalFindingsOpen: 0 },
                  A("A1", "internal_verifier"),
                ),
              "the assessor approving",
            );
          },
        );
        await p.check(
          "the independent verifier verifies; the review closes, the portfolio is closed to the assessor and the event is published",
          async () => {
            const r = await verify(V);
            expectEq([r.from, r.to], ["under_review", "verified"], "transition");
            expectEq(st(), "verified", "state");
            const h = sc.rt.store.get<any>(C.portfolio, "P1").stateHistory.at(-1);
            expectEq([h.to, h.by], ["verified", "V1"], "history");
            expectEq(
              sc.rt.store.list<any>(C.review).map((x) => x.doc.status),
              ["complete"],
              "review status",
            );
            await expectRefused(() => rec("C1"), "recording a decision on a verified portfolio");
            await expectRefused(
              () =>
                sc.call(
                  "POE-CORE-010",
                  {
                    portfolioId: "P1",
                    to: "returned",
                    reason: "Changing my mind after verification",
                  },
                  AS,
                ),
              "the assessor returning a verified portfolio",
              { status: 409 },
            );
            expect(
              sc.rt.bus.since(0, 500).some((e) => e.type === "portfolio.verified"),
              "no portfolio.verified event",
            );
          },
        );
        await p.check(
          "the decision chain stays linked and every decision is recorded exactly once with its assessor",
          async () => {
            const ds = sc.rt.store
              .list<any>(C.decision)
              .map((x) => x.doc)
              .sort((a, b) => a.id.localeCompare(b.id));
            expectEq(ds.length, 4, "decisions");
            expectEq([...new Set(ds.map((d) => d.decidedBy))], ["A1"], "who decided");
            expectEq(
              ds.map((d, k) => (k ? d.prevHash === ds[k - 1].hash : /^0+$/.test(d.prevHash))),
              [true, true, true, true],
              "chain links",
            );
            const ins = await sc.call<any>(
              "POE-ADM-025",
              { op: "inspect", decisionId: ds[3].id },
              ACTORS.admin,
            );
            expect(ins.hashLinksIntact === true, `chain: ${ins.chainProblem}`);
            await expectRefused(
              () =>
                sc.call(
                  "POE-ADM-025",
                  { op: "attempt_change", decisionId: ds[3].id, patch: { outcome: "competent" } },
                  ACTORS.admin,
                ),
              "an administrator changing a final decision",
            );
          },
        );
        await p.check(
          "the verification history built from the real events is independent throughout, and a self-verification is flagged",
          async () => {
            const ev = (kind: string, at: string, verifierId: string) => ({
              at,
              portfolioId: "P1",
              verifierId,
              assessorId: "A1",
              kind,
              note: kind,
            });
            const good = await sc.call<any>(
              "POE-VER-021",
              {
                events: [
                  ev("sampled", "2026-10-22T09:00:00Z", "V1"),
                  ev("findings_recorded", "2026-10-22T10:00:00Z", "V1"),
                  ev("confirmed", "2026-10-22T11:00:00Z", "V1"),
                ],
              },
              V,
            );
            expectEq(
              [good.status, good.independentThroughout, good.violations],
              ["confirmed", true, []],
              "independent history",
            );
            const bad = await sc.call<any>(
              "POE-VER-021",
              {
                events: [
                  ev("sampled", "2026-10-22T09:00:00Z", "A1"),
                  ev("findings_recorded", "2026-10-22T10:00:00Z", "A1"),
                ],
              },
              V,
            );
            expect(
              bad.independentThroughout === false && bad.violations.length > 0,
              "a verification by the assessor was not flagged",
            );
            const out = await sc.call<any>(
              "POE-AUD-009",
              {
                kind: "verification",
                subjectId: "P1",
                outcome: "verified",
                basis: "All four criteria decided; evidence sampled and confirmed",
              },
              V,
            );
            expectEq([out.entry.by, out.entry.immutable], ["V1", true], "verification record");
            await expectRefused(
              () =>
                sc.call(
                  "POE-AUD-009",
                  { kind: "verification", subjectId: "P1", outcome: "verified", basis: "ok" },
                  V,
                ),
              "a verification record with no basis",
            );
          },
        );
      },
    ),
);
