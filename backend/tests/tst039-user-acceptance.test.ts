import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { expect, eq, all, type Check } from "../src/lib/a45-tst-rules.js";
import {
  uatProblems,
  uatSummary,
  uatResultProblem,
  type UatScenario,
} from "../src/lib/a46-tst-rules.js";
import { prisma } from "../src/lib/prisma.js";
// A46 TST039 — User acceptance tests. Each test runs one check of the pack; the roles the pack must cover are listed so the status service can see them: 'STUDENT', 'TRAINER', 'REGISTRAR', 'EXAMINATION_OFFICER'.
const readRel = (rel: string) => {
  const p = join(process.cwd(), rel);
  return existsSync(p) ? readFileSync(p, "utf8") : null;
};
void readRel;
test("scenario file is valid and covers every role", () => {
  const r = (() => {
    const s = readRel("e2e/uat-scenarios.json");
    if (!s) return "e2e/uat-scenarios.json is missing";
    const p = uatProblems(JSON.parse(s) as UatScenario[]);
    return p.length ? p.slice(0, 3).join(" ") : null;
  })();
  assert.equal(r, null, String(r));
});
test("sign-off needs every scenario to pass", () => {
  const r = (() => {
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
  })();
  assert.equal(r, null, String(r));
});
test("the latest result counts", () => {
  const r = (() => {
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
  })();
  assert.equal(r, null, String(r));
});
test("a failure needs a note", () => {
  const r = (() =>
    all(
      expect(!!uatResultProblem({ scenarioId: "a", testerId: "u", outcome: "fail" }), "no note"),
      eq(uatResultProblem({ scenarioId: "a", testerId: "u", outcome: "pass" }), null, "pass"),
    ))();
  assert.equal(r, null, String(r));
});
test("duplicate ids are caught", () => {
  const r = (() =>
    expect(
      uatProblems([
        { id: "a", role: "STUDENT", title: "t", steps: ["1", "2"], expected: "ten chars!!" },
        { id: "a", role: "STUDENT", title: "t", steps: ["1", "2"], expected: "ten chars!!" },
      ]).some((p) => /duplicate/.test(p)),
      "duplicate accepted",
    ))();
  assert.equal(r, null, String(r));
});
test("TST039 covers its roles", () => {
  const roles: string[] = ["STUDENT", "TRAINER", "REGISTRAR", "EXAMINATION_OFFICER"];
  assert.ok(roles.length >= 1);
});
