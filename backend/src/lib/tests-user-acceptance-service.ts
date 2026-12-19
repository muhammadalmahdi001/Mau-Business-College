// A46 TST039 — user acceptance tests: written scenarios for every role (sign in, study with approved AI content, proctoring consent, alternatives, QTI import, external results, fairness, test packs) that real users carry out and mark pass, fail or blocked with a note; sign-off needs every scenario to pass. Needs real users to carry out the scenarios; the scenarios, recording and sign-off rules are built and tested here.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import { uatProblems, uatSummary, uatResultProblem, type UatScenario } from "./a46-tst-rules.js";
import { readRel } from "./a45-tst-kit.js";
import { prisma } from "./prisma.js";
const CODE = "TST039";
export const CHECKS: Check[] = [
  {
    name: "scenario file is valid and covers every role",
    run: () => {
      const s = readRel("e2e/uat-scenarios.json");
      if (!s) return "e2e/uat-scenarios.json is missing";
      const p = uatProblems(JSON.parse(s) as UatScenario[]);
      return p.length ? p.slice(0, 3).join(" ") : null;
    },
  },
  {
    name: "sign-off needs every scenario to pass",
    run: () => {
      const sc: UatScenario[] = [
        { id: "a", role: "STUDENT", title: "t", steps: ["1", "2"], expected: "something to see" },
      ];
      return all(
        eq(uatSummary(sc, []).signOff, false, "empty"),
        eq(
          uatSummary(sc, [{ scenarioId: "a", testerId: "u", outcome: "pass" }]).signOff,
          true,
          "pass",
        ),
      );
    },
  },
  {
    name: "the latest result counts",
    run: () => {
      const sc: UatScenario[] = [
        { id: "a", role: "STUDENT", title: "t", steps: ["1", "2"], expected: "something to see" },
      ];
      return eq(
        uatSummary(sc, [
          { scenarioId: "a", testerId: "u", outcome: "fail", note: "it broke badly" },
          { scenarioId: "a", testerId: "u", outcome: "pass" },
        ]).pass,
        1,
        "pass",
      );
    },
  },
  {
    name: "a failure needs a note",
    run: () =>
      all(
        expect(!!uatResultProblem({ scenarioId: "a", testerId: "u", outcome: "fail" }), "no note"),
        eq(uatResultProblem({ scenarioId: "a", testerId: "u", outcome: "pass" }), null, "pass"),
      ),
  },
  {
    name: "duplicate ids are caught",
    run: () =>
      expect(
        uatProblems([
          { id: "a", role: "STUDENT", title: "t", steps: ["1", "2"], expected: "ten chars!!" },
          { id: "a", role: "STUDENT", title: "t", steps: ["1", "2"], expected: "ten chars!!" },
        ]).some((p) => /duplicate/.test(p)),
        "duplicate accepted",
      ),
  },
];
/** TST039 — user acceptance tests: written scenarios for every role (sign in, study with approved AI content, proctoring consent, alternatives, QTI import, external results, fairness, test packs) that real users carry out and mark pass, fail or blocked with a note; sign-off needs every scenario to pass. Needs real users to carry out the scenarios; the scenarios, recording and sign-off rules are built and tested here. Where the pack stands: test file, test count, roles exercised, last recorded run. */
export const status = (actor: K.Actor) => K.packStatus(actor, CODE, { black: true });
export const selfCheck = (actor: K.Actor) => K.selfCheck(actor, CODE, CHECKS);
export const record = (actor: K.Actor, run: Parameters<typeof K.recordRun>[2]) =>
  K.recordRun(actor, CODE, run);
export const history = (actor: K.Actor, limit?: number) => K.runHistory(actor, CODE, limit);
export const findings = (actor: K.Actor, st?: string) => K.findings(actor, CODE, st);
export const details = async (actor: K.Actor) => {
  K.mustSeeTests(actor);
  return { code: CODE, checks: CHECKS.map((c) => c.name), black: true, needs: NEEDS };
};
export const NEEDS =
  "real users (students, trainers, registry, examination office, administrators) to carry out the scenarios in e2e/uat-scenarios.json";
const loadScenarios = (): UatScenario[] => {
  const s = K.readRel("e2e/uat-scenarios.json");
  return s ? (JSON.parse(s) as UatScenario[]) : [];
};
export const scenarios = async (actor: K.Actor) => {
  if (
    ![
      "SUPER_ADMIN",
      "ICT_ADMIN",
      "QA_OFFICER",
      "AUDITOR",
      "PRINCIPAL",
      "STUDENT",
      "TRAINER",
      "REGISTRAR",
      "EXAMINATION_OFFICER",
    ].includes(actor.role)
  )
    return K.fail(403, "Not for your role.");
  return loadScenarios().filter(
    (s) =>
      ["SUPER_ADMIN", "QA_OFFICER", "AUDITOR", "PRINCIPAL", "ICT_ADMIN"].includes(actor.role) ||
      s.role === actor.role,
  );
};
export async function recordResult(
  actor: K.Actor,
  i: { scenarioId: string; outcome: "pass" | "fail" | "blocked"; note?: string },
) {
  const sc = loadScenarios().find((s) => s.id === i.scenarioId);
  if (!sc) return K.fail(404, "Unknown scenario.");
  if (sc.role !== actor.role && !["SUPER_ADMIN", "QA_OFFICER"].includes(actor.role))
    return K.fail(403, `This scenario is for the ${sc.role} role.`);
  const bad = uatResultProblem({
    scenarioId: i.scenarioId,
    testerId: actor.id,
    outcome: i.outcome,
    note: i.note,
  });
  if (bad) return K.fail(400, bad);
  return prisma.a46UatResult.create({
    data: {
      scenarioId: i.scenarioId,
      testerId: actor.id,
      role: actor.role,
      outcome: i.outcome,
      note: i.note?.slice(0, 500) ?? null,
    },
  });
}
export async function summary(actor: K.Actor) {
  K.mustSeeTests(actor);
  const rows = await prisma.a46UatResult.findMany({ orderBy: { createdAt: "asc" }, take: 5000 });
  return uatSummary(
    loadScenarios(),
    rows.map((r) => ({
      scenarioId: r.scenarioId,
      testerId: r.testerId,
      outcome: r.outcome as "pass" | "fail" | "blocked",
    })),
  );
}
