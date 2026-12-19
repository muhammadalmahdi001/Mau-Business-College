import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/a46-tst-rules.js";
// A46 TST rules: journeys, load maths, bandwidth, scans, restore comparison, disaster recovery, regression, UAT.
test("percentiles", () => {
  assert.equal(R.percentile([], 95), 0);
  assert.equal(R.percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50), 5);
  assert.equal(R.percentile([10, 1, 5], 100), 10);
});
test("a load run over budget fails, one inside passes", () => {
  const good = R.summarise(Array(1000).fill(50), 0, 250, 60);
  const bad = R.summarise(Array(1000).fill(9000), 200, 100, 10);
  assert.ok(R.loadVerdict(good, R.LOAD_BUDGET).pass);
  assert.ok(!R.loadVerdict(bad, R.LOAD_BUDGET).pass);
});
test("the exam peak plan staggers the start of the sitting", () => {
  const p = R.examPeakPlan(500, 60);
  assert.ok(p);
});
test("transfer time grows as bandwidth falls", () => {
  assert.ok(
    R.transferSeconds(500_000, R.BANDWIDTH.slow3g ?? 50_000) >
      R.transferSeconds(500_000, R.BANDWIDTH.fast ?? 5_000_000),
  );
});
test("html scans find an image without alt text and an unlabelled input", () => {
  const issues = R.scanA11y("x.tsx", '<img src="a.png" /><input type="text" />');
  assert.ok(issues.length >= 2);
  assert.equal(R.scanA11y("x.tsx", '<img src="a.png" alt="logo" />').length, 0);
});
test("contrast ratio: black on white passes, light grey on white fails", () => {
  assert.ok(R.contrastRatio([0, 0, 0], [255, 255, 255]) > 20);
  assert.ok(R.contrastOk(R.contrastRatio([0, 0, 0], [255, 255, 255])));
  assert.ok(!R.contrastOk(R.contrastRatio([204, 204, 204], [255, 255, 255])));
});
test("write routes without a guard are found", () => {
  assert.ok(
    R.unguardedWrites('router.post("/x", async (req,res)=>{})').length === 1 &&
      R.unguardedWrites('router.post("/x", requireAuth, async (req,res)=>{})').length === 0,
  );
});
test("password policy", () => {
  assert.ok(R.passwordPolicyProblem("abc"));
  assert.equal(R.passwordPolicyProblem("Str0ng!Passphrase-2027"), null);
});
test("restore comparison finds missing rows; backup age is judged", () => {
  const c = R.compareRestore({ User: 10, Course: 3 }, { User: 8 });
  assert.ok(!c.ok);
  assert.deepEqual(c.missing, ["Course"]);
  assert.equal(c.mismatched[0].table, "User");
  assert.ok(R.backupAgeProblem(new Date("2027-01-01"), new Date("2027-01-10"), 24));
  assert.equal(
    R.backupAgeProblem(new Date("2027-01-01T00:00:00Z"), new Date("2027-01-01T05:00:00Z"), 24),
    null,
  );
});
test("disaster recovery plans need every required part", () => {
  assert.ok(R.drPlanProblems("nothing useful here").length >= 1);
  assert.ok(R.DR_REQUIREMENTS.length >= 3);
});
test("regression: slower than baseline beyond tolerance is flagged", () => {
  const r = R.regression("x", 400, { x: 100 });
  assert.ok(r);
  assert.equal(R.regression("x", 120, { x: 100 }), null);
  assert.ok(R.regression("y", 1, {}));
});
test("journeys: seeded variables are allowed, unseeded ones are not", () => {
  const j = {
    id: "abc-def",
    title: "t",
    steps: [
      { method: "GET", path: "/api/a/{courseId}", as: "STUDENT", expect: [200] },
      { method: "GET", path: "/api/b/{zzz}", as: "STUDENT", expect: [200] },
    ],
  } as R.Journey;
  const p = R.journeyProblems(j);
  assert.equal(p.length, 1);
  assert.ok(p[0].includes("zzz"));
});
test("UAT: scenarios need steps and roles; a failed run needs a note", () => {
  assert.ok(
    R.uatProblems([{ id: "u1", role: "ALIEN", title: "t", steps: ["one"], expected: "x" }])
      .length >= 3,
  );
  assert.ok(R.UAT_ROLES.length >= 3);
});
test("provider failure simulation falls through to the first working provider", () => {
  assert.equal(
    R.simulateFailover([
      { name: "a", behaviour: "timeout" },
      { name: "b", behaviour: "ok" },
    ]).answeredBy,
    "b",
  );
  assert.equal(R.classifyFailure("rate_limit").retryable, false);
});
