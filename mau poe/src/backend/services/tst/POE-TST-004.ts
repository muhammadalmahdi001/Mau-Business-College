import { defineService } from "../../core/service";
import { expect, expectEq, expectRefused, runProbe, type ProbeReport } from "../../core/probe";
import { A, ACTORS, STAFF_ALL, submitDemo, type Scratch } from "../../runtime/scratch";
import { C } from "../../runtime/collections";

/**
 * Unit tests for the assessment decision rules. Each check feeds a rule a small case and compares the answer with what the rule
 * must say: a unit cannot be competent over an unmet required criterion, a recommendation is never an official result, an outcome
 * outside the scheme is refused, a decision is stamped by the server, a final decision is never edited in place, and so on.
 * The stored rules (who may record, correction history) run against a throw-away instance.
 */
export default defineService<Record<string, never>, ProbeReport>(
  {
    code: "POE-TST-004",
    name: "Unit-test assessment decision rules",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (_i, ctx) =>
    runProbe(
      ctx,
      {
        code: "POE-TST-004",
        title: "Assessment decision rules",
        profile: "smoke",
        scratch: { demo: true },
      },
      async (p, s) => {
        const sc = s as Scratch;
        const svc = <T = any>(code: string, input: unknown, actor = STAFF_ALL) =>
          sc.call<T>(code, input, actor);
        await p.check(
          "DEC-002 derives the outcome: unmet required wins, undecided is pending, optional minimum applies",
          async () => {
            expectEq(
              (
                await svc("POE-DEC-002", {
                  results: [
                    { criterionId: "a", required: true, met: true },
                    { criterionId: "b", required: true, met: true },
                  ],
                })
              ).outcome,
              "competent",
              "all required met",
            );
            const un = await svc("POE-DEC-002", {
              results: [
                { criterionId: "a", required: true, met: true },
                { criterionId: "b", required: true, met: false },
                { criterionId: "c", required: true, met: null },
              ],
            });
            expectEq(
              un.outcome,
              "not_yet_competent",
              "one required criterion unmet (even with another undecided)",
            );
            expectEq(un.unmetRequired, ["b"], "unmet list");
            expectEq(
              (
                await svc("POE-DEC-002", {
                  results: [{ criterionId: "a", required: true, met: null }],
                })
              ).outcome,
              "pending",
              "undecided required criterion",
            );
            expectEq(
              (
                await svc("POE-DEC-002", {
                  results: [
                    { criterionId: "a", required: true, met: true },
                    { criterionId: "o", required: false, met: false },
                  ],
                  minOptionalMet: 1,
                })
              ).outcome,
              "not_yet_competent",
              "optional minimum not reached",
            );
            expect(
              (await svc("POE-DEC-002", { results: [] })).derivedForRecommendationOnly === true,
              "a derived outcome must be marked recommendation-only",
            );
          },
        );
        await p.check(
          "DEC-003 an outcome beyond competent / not-yet-competent needs a current scheme authorisation with grading criteria",
          async () => {
            const auth = [
              {
                outcomeValue: "merit",
                authorisedBy: "Awarding body",
                authorisationRef: "AB-12",
                requiresGradingCriteria: true,
                validFrom: "2026-01-01",
                validTo: "2026-12-31",
              },
            ];
            const base = ["competent", "not_yet_competent"];
            const run = (o: Record<string, unknown>) =>
              svc<any>("POE-DEC-003", {
                outcomeValue: "merit",
                baseOutcomeValues: base,
                authorisations: auth,
                gradingCriteriaEvidenced: true,
                asOf: "2026-06-01",
                ...o,
              });
            expect((await run({})).permitted === true, "authorised, in force, evidenced");
            expect(
              (await run({ gradingCriteriaEvidenced: false })).permitted === false,
              "without grading criteria",
            );
            expect(
              (await run({ asOf: "2027-02-01" })).permitted === false,
              "after the authorisation expired",
            );
            expect((await run({ asOf: "2025-12-01" })).permitted === false, "before it starts");
            expect(
              (await run({ outcomeValue: "distinction" })).permitted === false,
              "never authorised",
            );
            expect(
              (await run({ outcomeValue: "competent" })).permitted === true,
              "base outcome needs no authorisation",
            );
          },
        );
        await p.check(
          "DEC-004 the server stamps who and when; client-supplied identity or time is ignored; vocabulary, rationale, evidence and tool are required",
          async () => {
            const good = {
              id: "D-x",
              portfolioId: "P1",
              criterionId: "C1",
              outcome: "competent",
              allowedOutcomes: ["competent", "not_yet_competent"],
              toolId: "T-1",
              toolVersion: "1",
              rationale: "Observed the learner measuring accurately on the bench",
              evidenceIds: ["E1"],
              asRecommendation: false,
            };
            const r = await svc<any>(
              "POE-DEC-004",
              { ...good, clientDecidedBy: "someone-else", clientDecidedAt: "2001-01-01T00:00:00Z" },
              ACTORS.assessor,
            );
            expectEq(r.decision.decidedBy, "A1", "decision maker");
            expectEq(r.decision.decidedAt, sc.clock.now.toISOString(), "decision time");
            expectEq(
              r.ignored.sort(),
              ["clientDecidedAt", "clientDecidedBy"],
              "ignored client fields",
            );
            for (const [bad, what] of [
              [{ outcome: "excellent" }, "an outcome outside the vocabulary"],
              [{ rationale: "ok" }, "a short rationale"],
              [{ evidenceIds: [] }, "no evidence"],
              [{ toolId: undefined }, "no assessment tool"],
            ] as const)
              await expectRefused(
                () => svc("POE-DEC-004", { ...good, ...bad }, ACTORS.assessor),
                what,
                { status: 422 },
              );
          },
        );
        await p.check(
          "DEC-005/006 criterion decisions are complete and unique; a unit cannot be competent over an unmet or undecided required criterion",
          async () => {
            const crit = [
              { id: "C1", required: true },
              { id: "C2", required: true },
            ];
            const d = (criterionId: string, evidenceIds: string[] = ["E1"]) => ({
              criterionId,
              outcome: "competent",
              evidenceIds,
              decidedBy: "A1",
            });
            expect(
              (
                await svc<any>("POE-DEC-005", {
                  required: true,
                  criteria: crit,
                  decisions: [d("C1"), d("C2")],
                })
              ).complete === true,
              "complete set",
            );
            expectEq(
              (
                await svc<any>("POE-DEC-005", {
                  required: true,
                  criteria: crit,
                  decisions: [d("C1")],
                })
              ).missing,
              ["C2"],
              "missing criterion",
            );
            expectEq(
              (
                await svc<any>("POE-DEC-005", {
                  required: true,
                  criteria: crit,
                  decisions: [d("C1"), d("C1"), d("C2", [])],
                })
              ).duplicates,
              ["C1"],
              "duplicate decision",
            );
            const u = (unitOutcome: string, met: Array<boolean | null>, extra = {}) =>
              svc<any>("POE-DEC-006", {
                unitId: "U1",
                unitOutcome,
                criteria: met.map((m, k) => ({ id: `C${k}`, required: true, met: m })),
                decidedBy: "A1",
                ...extra,
              });
            expect(
              (await u("competent", [true, false])).consistent === false,
              "competent over an unmet criterion",
            );
            expect(
              (await u("competent", [true, null])).consistent === false,
              "competent over an undecided criterion",
            );
            expect(
              (await u("not_yet_competent", [true, true])).consistent === false,
              "not-yet over a fully met unit",
            );
            expect(
              (await u("competent", [true, true], { verifiedBy: "A1" })).consistent === false,
              "verified by its own maker",
            );
            expect(
              (await u("competent", [true, true], { verifiedBy: "V1" })).consistent === true,
              "consistent unit",
            );
          },
        );
        await p.check(
          "DEC-007/008 a decision must cite evidence that exists, is accepted and is mapped to its criterion; rationales must be specific and not copied",
          async () => {
            const ev = [
              { id: "E1", status: "accepted", criterionIds: ["C1"] },
              { id: "E2", status: "submitted", criterionIds: ["C1"] },
              { id: "E3", status: "accepted", criterionIds: ["C9"] },
            ];
            const r = await svc<any>("POE-DEC-007", {
              decisions: [
                { decisionId: "d1", criterionId: "C1", outcome: "competent", evidenceIds: ["E1"] },
                { decisionId: "d2", criterionId: "C1", outcome: "competent", evidenceIds: ["E2"] },
                { decisionId: "d3", criterionId: "C1", outcome: "competent", evidenceIds: ["E3"] },
                { decisionId: "d4", criterionId: "C1", outcome: "competent", evidenceIds: ["E7"] },
                { decisionId: "d5", criterionId: "C1", outcome: "competent", evidenceIds: [] },
              ],
              evidence: ev,
              competentOutcomes: ["competent"],
            });
            expectEq(r.supported, ["d1"], "supported decisions");
            expectEq(
              new Set(r.problems.map((x: any) => x.decisionId)),
              new Set(["d2", "d3", "d4", "d5"]),
              "decisions with problems",
            );
            const text =
              "Evidence E1 shows the learner measuring the plank to the nearest millimetre and marking out every cut line to the drawing without help";
            const rat = await svc<any>("POE-DEC-008", {
              entries: [
                {
                  decisionId: "a",
                  outcome: "competent",
                  rationale: text,
                  citedEvidenceIds: ["E1"],
                },
                {
                  decisionId: "b",
                  outcome: "competent",
                  rationale: text,
                  citedEvidenceIds: ["E1"],
                },
                {
                  decisionId: "c",
                  outcome: "competent",
                  rationale: "Good work",
                  citedEvidenceIds: ["E2"],
                },
              ],
            });
            expectEq(rat.nearDuplicates, [["a", "b"]], "copied rationale");
            expect(
              rat.problems.some((x: any) => x.decisionId === "c"),
              "a one-line rationale with no link to its evidence is flagged",
            );
            expect(rat.acceptable === false, "overall verdict");
          },
        );
        await p.check(
          "DEC-009/015/016/020 reassessment limits; the official gradebook is never overwritten by an unapproved or different outcome; a complete portfolio is not a qualification",
          async () => {
            const base = {
              priorDecisions: [
                { outcome: "not_yet_competent", status: "final", decidedAt: "2026-01-01" },
              ],
              maxAttempts: 2,
              reason: "Learner has completed the remedial workshop",
              remediationEvidenceIds: ["E5"],
            };
            expect((await svc<any>("POE-DEC-009", base)).allowed === true, "first reassessment");
            expect(
              (
                await svc<any>("POE-DEC-009", {
                  ...base,
                  priorDecisions: [...base.priorDecisions, ...base.priorDecisions],
                })
              ).allowed === false,
              "beyond the attempt limit",
            );
            expect(
              (
                await svc<any>("POE-DEC-009", {
                  ...base,
                  priorDecisions: [
                    { outcome: "competent", status: "final", decidedAt: "2026-01-01" },
                  ],
                })
              ).allowed === false,
              "already competent",
            );
            expect(
              (await svc<any>("POE-DEC-009", { ...base, remediationEvidenceIds: [] })).allowed ===
                false,
              "no remediation evidence",
            );
            expectEq(
              (
                await svc<any>("POE-DEC-016", {
                  official: null,
                  incoming: { outcome: "competent", status: "recommended" },
                  policy: "gradebook_authoritative",
                })
              ).action,
              "hold_pending",
              "recommendation",
            );
            await expectRefused(
              () =>
                svc("POE-DEC-016", {
                  official: {
                    outcome: "not_yet_competent",
                    recordedAt: "x",
                    recordedBy: "registrar",
                  },
                  incoming: { outcome: "competent", status: "final" },
                  policy: "gradebook_authoritative",
                }),
              "overwriting a different official grade",
              { status: 403 },
            );
            expectEq(
              (
                await svc<any>("POE-DEC-016", {
                  official: { outcome: "competent", recordedAt: "x", recordedBy: "registrar" },
                  incoming: { outcome: "competent", status: "final" },
                  policy: "gradebook_authoritative",
                })
              ).action,
              "noop",
              "identical outcome",
            );
            expectEq(
              (
                await svc<any>("POE-DEC-015", {
                  unitId: "U1",
                  poeOutcome: "competent",
                  gradebookOutcome: "NYC",
                  policy: "gradebook_authoritative",
                  mapping: {},
                })
              ).authoritativeOutcome,
              "NYC",
              "gradebook stays authoritative",
            );
            expectEq(
              (
                await svc<any>("POE-DEC-015", {
                  unitId: "U1",
                  poeOutcome: "competent",
                  gradebookOutcome: "C",
                  policy: "gradebook_authoritative",
                  mapping: { competent: "C" },
                })
              ).status,
              "in_agreement",
              "mapped outcomes agree",
            );
            await expectRefused(
              () => svc("POE-DEC-020", { request: "issue_certificate", portfolioComplete: true }),
              "certificate with no award reference",
              { status: 403 },
            );
          },
        );
        await p.check(
          "DEC-018/019 result integrity finds gaps and duplicates; exports contain final decisions only and are safe in a spreadsheet",
          async () => {
            const rows = [
              {
                decisionId: "d1",
                unitId: "U1",
                outcome: "competent",
                status: "final",
                decidedAt: "2026-02-01",
              },
              {
                decisionId: "d2",
                unitId: "U1",
                outcome: "competent",
                status: "final",
                decidedAt: "2026-02-02",
              },
              {
                decisionId: "d3",
                unitId: "U9",
                outcome: "competent",
                status: "final",
                decidedAt: "2026-02-03",
              },
            ];
            const r = await svc<any>("POE-DEC-018", {
              portfolioUnitIds: ["U1", "U2"],
              results: rows,
              verifiedAt: "2026-02-02T12:00:00Z",
            });
            expectEq(
              new Set(r.problems.map((x: any) => x.kind)),
              new Set(["missing_unit", "duplicate_final", "orphan_unit", "final_after_verified"]),
              "problem kinds",
            );
            const x = await svc<any>("POE-DEC-019", {
              format: "csv",
              decisions: [
                {
                  learnerRef: "R-1",
                  unitCode: "U-101",
                  outcome: "competent",
                  status: "final",
                  decidedOn: "2026-02-01",
                },
                {
                  learnerRef: "=cmd|x",
                  unitCode: "U-102",
                  outcome: "competent",
                  status: "recommended",
                  decidedOn: "2026-02-01",
                },
                {
                  learnerRef: '=HYPERLINK("x")',
                  unitCode: "U-103",
                  outcome: "competent",
                  status: "final",
                  decidedOn: "2026-02-01",
                },
              ],
            });
            expectEq(x.rows, 2, "exported rows");
            expectEq(x.excludedProvisional, 1, "provisional rows excluded");
            expect(!/(^|\r\n)[=+\-@]/.test(x.csv), "a cell starts with a formula character");
            expect(!x.csv.includes("cmd|x"), "a recommendation leaked into the export");
          },
        );
        await p.check(
          "stored rules: only the assigned assessor decides, never the learner or trainer; one decision per criterion; corrections add a revision and keep the original; final decisions cannot be edited in place",
          async () => {
            await submitDemo(sc);
            const rec = (c: string, a = ACTORS.assessor) =>
              sc.call<any>(
                "POE-AUD-008",
                {
                  op: "record",
                  portfolioId: "P1",
                  criterionId: c,
                  outcome: "competent",
                  rationale: "Observed and evidenced adequately",
                },
                a,
              );
            await expectRefused(
              () => rec("C1", ACTORS.learner),
              "the learner recording a decision",
            );
            await expectRefused(
              () => rec("C1", A("T1", "trainer", "internal_assessor")),
              "the learner's own trainer recording a decision",
            );
            await expectRefused(
              () => rec("C1", ACTORS.assessor2),
              "an assessor who is not assigned",
            );
            const d1 = await rec("C1");
            expectEq(d1.decision.revision, 1, "first revision");
            await expectRefused(() => rec("C1"), "a second decision for the same criterion");
            const fix = await sc.call<any>(
              "POE-AUD-008",
              {
                op: "correct",
                decisionId: d1.decision.id,
                outcome: "not_yet_competent",
                rationale: "Re-examined the photograph and found the measurement was off",
                reason: "new evidence reviewed",
              },
              ACTORS.assessor,
            );
            expectEq(fix.decision.revision, 2, "correction revision");
            expectEq(fix.decision.supersedes, d1.decision.id, "correction points at the original");
            expectEq(
              sc.rt.store.get<any>(C.decision, d1.decision.id).outcome,
              "competent",
              "the original decision text",
            );
            await expectRefused(
              () =>
                sc.call(
                  "POE-ADM-025",
                  {
                    op: "attempt_change",
                    decisionId: d1.decision.id,
                    patch: { outcome: "not_yet_competent" },
                  },
                  ACTORS.admin,
                ),
              "an administrator editing a final decision",
              { status: 403 },
            );
            const insp = await sc.call<any>(
              "POE-ADM-025",
              { op: "inspect", decisionId: fix.decision.id },
              ACTORS.admin,
            );
            expect(
              insp.hashLinksIntact === true && insp.revisions === 2,
              "hash links and revision count after a correction",
            );
            const hist = await sc.call<any>(
              "POE-AUD-008",
              { op: "history", portfolioId: "P1", criterionId: "C1" },
              ACTORS.assessor,
            );
            expect(
              JSON.stringify(hist).includes(d1.decision.id) &&
                JSON.stringify(hist).includes(fix.decision.id),
              "history lists both revisions",
            );
          },
        );
      },
    ),
);
