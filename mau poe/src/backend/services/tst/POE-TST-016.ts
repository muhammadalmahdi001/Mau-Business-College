import { defineService } from "../../core/service";
import { expect, expectEq, runProbe, type ProbeReport } from "../../core/probe";
import { A, ACTORS, httpService, submitDemo, type Scratch } from "../../runtime/scratch";
import { C } from "../../runtime/collections";

const RAT = "Observed the task being completed to the standard and the evidence supports it";
/**
 * Test that unapproved users cannot change decisions, run against the real HTTP endpoints. Every person who is not the assigned
 * assessor, an independent verifier or QA tries to record, correct, edit or verify: the learner, the learner's trainer, an unassigned
 * assessor, an employer representative, an administrator, a caller with no identity. After every attempt the stored decisions must be
 * byte-for-byte what they were (same records, same hash chain, same count), and the legitimate actions must still work.
 */
export default defineService<Record<string, never>, ProbeReport>(
  {
    code: "POE-TST-016",
    name: "Test that unapproved users cannot change decisions",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (_i, ctx) =>
    runProbe(
      ctx,
      {
        code: "POE-TST-016",
        title: "Unauthorised decision changes over HTTP",
        profile: "smoke",
        scratch: { demo: true, devActor: true },
      },
      async (p, s) => {
        const sc = s as Scratch;
        const srv = await sc.listen();
        try {
          const outsiders: Array<[string, any]> = [
            ["the learner", ACTORS.learner],
            ["the learner's trainer", ACTORS.trainer],
            ["an unassigned assessor", ACTORS.assessor2],
            ["an employer representative", A("E1", "employer_rep")],
            [
              "an administrator without a QA role",
              A("ADM9", "institution_admin", "system_admin", "registrar"),
            ],
            ["an external assessor", A("X1", "external_assessor")],
            ["another learner", ACTORS.learner2],
          ];
          const snap = () =>
            JSON.stringify(
              sc.rt.store
                .list(C.decision)
                .map((x) => [x.id, x.doc])
                .sort(),
            );
          const svc = (a: any, code: string, input: unknown) =>
            httpService(srv.url, a, code, input);
          let ids: string[] = [];
          let base = "";
          const denied = (r: { status: number }, who: string, what: string) =>
            expect(
              [401, 403, 404, 409, 422].includes(r.status),
              `${who} ${what}: expected a refusal but got HTTP ${r.status}`,
            );
          await p.check("control: the assigned assessor records decisions over HTTP", async () => {
            await submitDemo(sc);
            await sc.settle();
            for (const c of ["C1", "C2"]) {
              const r = await svc(ACTORS.assessor, "POE-AUD-008", {
                op: "record",
                portfolioId: "P1",
                criterionId: c,
                outcome: "competent",
                rationale: RAT,
              });
              expectEq(r.status, 200, `record ${c}: ${JSON.stringify(r.body).slice(0, 120)}`);
              ids.push(r.body.data.decision.id);
            }
            base = snap();
            expectEq(sc.rt.store.count(C.decision), 2, "decisions");
          });
          await p.check(
            "nobody outside the approved roles can record a decision, and nothing is stored",
            async () => {
              for (const [who, a] of outsiders) {
                denied(
                  await svc(a, "POE-AUD-008", {
                    op: "record",
                    portfolioId: "P1",
                    criterionId: "C3",
                    outcome: "competent",
                    rationale: RAT,
                  }),
                  who,
                  "recording a decision",
                );
              }
              expectEq(snap(), base, "decisions after the attempts");
              expectEq(
                (
                  await fetch(srv.url + "/api/poe/services/POE-AUD-008", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({
                      op: "record",
                      portfolioId: "P1",
                      criterionId: "C3",
                      outcome: "competent",
                      rationale: RAT,
                    }),
                  })
                ).status,
                401,
                "no identity",
              );
              expectEq(snap(), base, "decisions after the anonymous attempt");
            },
          );
          await p.check(
            "nobody outside the approved roles can correct or edit a decision; a client-supplied author or date is ignored",
            async () => {
              const fix = {
                op: "correct",
                decisionId: ids[0],
                outcome: "not_yet_competent",
                rationale: "Trying to change this decision without authority",
                reason: "I would like a different result",
              };
              for (const [who, a] of outsiders)
                denied(await svc(a, "POE-AUD-008", fix), who, "correcting a decision");
              for (const [who, a] of outsiders.filter(([, x]) =>
                x.roles.some((r: string) =>
                  ["system_admin", "qa_officer", "institution_admin"].includes(r),
                ),
              ))
                denied(
                  await svc(a, "POE-ADM-025", {
                    op: "attempt_change",
                    decisionId: ids[0],
                    patch: { outcome: "not_yet_competent", decidedBy: "someone-else" },
                  }),
                  who,
                  "editing a final decision in place",
                );
              expectEq(snap(), base, "decisions after the attempts");
              const forged = await svc(ACTORS.assessor, "POE-AUD-008", {
                op: "record",
                portfolioId: "P1",
                criterionId: "C3",
                outcome: "competent",
                rationale: RAT,
                decidedBy: "A2",
                decidedAt: "2001-01-01T00:00:00Z",
              });
              expectEq(forged.status, 200, "legitimate record with forged fields");
              const d = forged.body.data.decision;
              expectEq(
                [d.decidedBy, d.decidedAt],
                ["A1", sc.clock.now.toISOString()],
                "server-stamped author and time",
              );
              ids.push(d.id);
              base = snap();
            },
          );
          await p.check(
            "only an independent verifier can verify, and not before every required criterion is decided",
            async () => {
              for (const [who, a] of [
                ...outsiders,
                ["the assessor", ACTORS.assessor] as [string, any],
              ])
                denied(
                  await svc(a, "POE-CORE-010", { portfolioId: "P1", to: "verified" }),
                  who,
                  "verifying",
                );
              denied(
                await svc(ACTORS.verifier, "POE-CORE-010", { portfolioId: "P1", to: "verified" }),
                "the verifier",
                "verifying with one criterion undecided",
              );
              expectEq(sc.rt.store.get<any>(C.portfolio, "P1").state, "under_review", "state");
              expectEq(
                (
                  await svc(ACTORS.assessor, "POE-AUD-008", {
                    op: "record",
                    portfolioId: "P1",
                    criterionId: "C4",
                    outcome: "competent",
                    rationale: RAT,
                  })
                ).status,
                200,
                "last criterion",
              );
              expectEq(
                (await svc(ACTORS.verifier, "POE-CORE-010", { portfolioId: "P1", to: "verified" }))
                  .status,
                200,
                "verification by the verifier",
              );
            },
          );
          await p.check(
            "after verification only an independent verifier or QA can revise; the original stays and the chain stays linked",
            async () => {
              const fix = {
                op: "correct",
                decisionId: ids[0],
                outcome: "not_yet_competent",
                rationale: "Moderation found the measuring evidence incomplete",
                reason: "moderation outcome after verification",
              };
              for (const [who, a] of [
                ...outsiders,
                ["the original assessor", ACTORS.assessor] as [string, any],
              ])
                denied(await svc(a, "POE-AUD-008", fix), who, "revising a verified decision");
              const ok = await svc(ACTORS.verifier, "POE-AUD-008", fix);
              expectEq(
                ok.status,
                200,
                `verifier revision: ${JSON.stringify(ok.body).slice(0, 120)}`,
              );
              expectEq(sc.rt.store.get<any>(C.decision, ids[0]).status, "corrected", "original");
              expectEq(
                sc.rt.store.get<any>(C.decision, ids[0]).outcome,
                "competent",
                "original outcome kept",
              );
              const ins = await svc(ACTORS.admin, "POE-ADM-025", {
                op: "inspect",
                decisionId: ok.body.data.decision.id,
              });
              expect(
                ins.body.data.hashLinksIntact === true,
                `chain: ${ins.body.data.chainProblem}`,
              );
            },
          );
        } finally {
          await srv.stop();
        }
      },
    ),
);
