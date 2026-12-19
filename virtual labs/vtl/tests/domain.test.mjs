import test from "node:test";
import assert from "node:assert/strict";
import { call } from "./helpers.mjs";
const near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) <= e, `${a} !~ ${b}`);
test("CYB-017 CVSS v3.1 base scores match the specification examples", async () => {
  const { cvss } = await import("../services/cyblab/CYB-017.mjs");
  assert.equal(cvss("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H").score, 9.8);
  assert.equal(cvss("CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N").score, 6.1);
  assert.equal(cvss("CVSS:3.1/AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H").score, 7.8);
});
test("CYB-008 brute force + success-after-failure + spraying + impossible travel", async () => {
  const r = await call("CYB-008");
  const t = r.findings.map((f) => f.type);
  for (const x of [
    "BRUTE_FORCE",
    "SUCCESS_AFTER_FAILURES",
    "PASSWORD_SPRAYING",
    "IMPOSSIBLE_TRAVEL",
  ])
    assert.ok(t.includes(x), x);
});
test("CYB-013 AES-GCM round-trip and tamper detection", async () => {
  const e = await call("CYB-013", { action: "encrypt", iterations: 20000 });
  const d = await call("CYB-013", { action: "decrypt", package: e.package, iterations: 20000 });
  assert.equal(d.plaintext, "Synthetic exam paper: Q1 ...");
  const w = await call("CYB-013", {
    action: "decrypt",
    package: e.package,
    passphrase: "wrong-pass-1",
    iterations: 20000,
  });
  assert.equal(w.ok, false);
  const t = await call("CYB-013", { action: "tamper-test", iterations: 20000 });
  assert.equal(t.flippedOneBit.ok, false);
  assert.equal(t.untouched, true);
});
test("CYB-024 custody gaps and tampering detected", async () => {
  const r = await call("CYB-024");
  assert.equal(r.custodyIntact, false);
  assert.ok(r.issues.some((i) => /gap/.test(i.issue)));
  const ok = await call("CYB-024", {
    entries: [{ t: "2026-01-01T00:00:00Z", from: "A", to: "B", action: "x", signed: true }],
  });
  const t = await call("CYB-024", {
    entries: [{ t: "2026-01-01T00:00:00Z", from: "A", to: "B", action: "x", signed: true }],
    suppliedHashes: ["bad"],
  });
  assert.equal(t.tamperDetectedAtEntry, 1);
  assert.equal(ok.custodyIntact, true);
});
test("SDL-002 sandbox kills infinite loops and denies capabilities", async () => {
  const loop = await call("SDL-002", { code: "while(true){}", timeoutMs: 300 });
  assert.equal(loop.status, "timeout");
  const caps = await call("SDL-002", {
    code: "console.log(typeof require, typeof process, typeof fetch)",
  });
  assert.deepEqual(caps.stdout, ["undefined undefined undefined"]);
  const syn = await call("SDL-002", { code: "let x = ;" });
  assert.equal(syn.status, "error");
});
test("SDL-013 unit tests catch a wrong implementation", async () => {
  const r = await call("SDL-013", { code: "function isLeapYear(y){return y%4===0}" });
  assert.equal(r.passed, 3);
  assert.equal(r.results.find((x) => x.test === "century not leap").pass, false);
});
test("SDL-014 hidden tests never leak and detect hard-coding; attempts are limited", async () => {
  const r = await call("SDL-014");
  assert.equal(r.scorePct, 100);
  assert.ok(r.hidden.every((h) => !("expected" in h) && !("input" in h)));
  const hard = await call("SDL-014", {
    code: 'function fizzbuzz(n){ if(n===3)return "Fizz"; if(n===5)return "Buzz"; if(n===15)return "FizzBuzz"; if(n===7)return "7"; if(n===30) return "FizzBuzz"; return "1"; }',
  });
  assert.ok(hard.integrityFlags.length);
});
test("SDL-016 git merge: conflict then resolution; fast-forward", async () => {
  const r = await call("SDL-016");
  assert.ok(r.transcript.some((t) => /CONFLICT/.test(t.out)));
  assert.equal(r.conflictOpen, false);
  const ff = await call("SDL-016", {
    script:
      'write a 1\ncommit -m "one"\nbranch b\ncheckout b\nwrite a 2\ncommit -m "two"\ncheckout main\nmerge b',
  });
  assert.match(ff.transcript.at(-1).out, /Fast-forward/);
});
test("SDL-040 CI: failure skips dependents, cycle rejected", async () => {
  const r = await call("SDL-040");
  assert.equal(r.pipelineStatus, "FAILED");
  assert.deepEqual(r.skipped.sort(), ["build", "deploy", "e2e"]);
  await assert.rejects(
    () =>
      call("SDL-040", {
        jobs: [
          { name: "a", needs: ["b"], sec: 1 },
          { name: "b", needs: ["a"], sec: 1 },
        ],
      }),
    /cycle/i,
  );
});
test("ICTL-018 formula engine: values, DIV/0, circular, expectations", async () => {
  const r = await call("ICTL-018");
  assert.equal(r.values.B1, 60);
  assert.equal(r.values.B3, "High");
  assert.equal(r.values.B4, "#DIV/0!");
  assert.equal(r.values.C1, "#CIRC!");
  assert.ok(r.allExpectedPass);
});
test("ICTL-031 WCAG contrast: black/white is 21:1", async () => {
  const r = await call("ICTL-031", {
    pairs: [
      { label: "bw", fg: "#000000", bg: "#ffffff" },
      { label: "grey", fg: "#777777", bg: "#ffffff" },
    ],
  });
  assert.equal(r.results[0].ratio, 21);
  assert.equal(r.results[1].normalTextAA, true === r.results[1].ratio >= 4.5);
  assert.ok(r.results[1].ratio > 4.4 && r.results[1].ratio < 4.6);
});
test("STL-015 Welch t-test matches reference values", async () => {
  const r = await call("STL-015");
  near(r.t, 3.3378, 0.001);
  near(r.df, 16.87, 0.02);
  near(r.pValue, 0.00393, 0.0002);
});
test("STL-014 t critical value for df=14 is 2.1448", async () => {
  const r = await call("STL-014");
  near(r.tCritical, 2.1448, 0.001);
});
test("STL-011 binomial and normal probabilities", async () => {
  const b = await call("STL-011", { dist: "binomial", n: 10, p: 0.3, a: 2 });
  near(b["P(X=a)"], 0.233474, 1e-5);
  const n = await call("STL-011", { dist: "normal", mu: 0, sigma: 1, a: -1.96, b: 1.96 });
  near(n["P(a<=X<=b)"], 0.95, 0.001);
});
test("STL-010 chi-square independence test", async () => {
  const r = await call("STL-010", {
    counts: [
      [20, 30],
      [30, 20],
    ],
  });
  near(r.chiSquare, 4, 0.001);
  near(r.pValue, 0.0455, 0.001);
});
test("STL-017 regression recovers the line", async () => {
  const r = await call("STL-017", { x: [1, 2, 3, 4, 5], y: [3, 5, 7, 9, 11], predictAt: 7 });
  near(r.slope.estimate, 2, 1e-6);
  near(r.intercept.estimate, 1, 1e-6);
  near(r.rSquared, 1, 1e-9);
  assert.ok(r.prediction.extrapolation);
});
test("STL-013 sample size for proportion: n0=385 at 95%/5%", async () => {
  const r = await call("STL-013", { population: 0, designEffect: 1, responseRatePct: 100 });
  assert.equal(r.infinitePopulationN, 385);
});
test("BNK-016 amortisation instalment and zero closing balance", async () => {
  const r = await call("BNK-016", { principal: 300000, annualRatePct: 12, months: 12 });
  near(r.instalment, 26654.63, 0.01);
  assert.equal(r.schedule.at(-1).balance, 0);
  near(r.effectiveAnnualRatePct, 12.68, 0.01);
});
test("BNK-006 double entry balances and rules reject", async () => {
  const r = await call("BNK-006");
  assert.equal(r.trialBalance.balanced, true);
  assert.deepEqual(
    r.results.map((x) => x.status),
    ["POSTED", "REJECTED", "POSTED", "REJECTED", "POSTED", "REJECTED"],
  );
});
test("BNK-026 default reconciliation proves adjusted balances agree", async () => {
  const r = await call("BNK-026");
  assert.equal(r.reconciled, true);
});
test("BNK-028 structuring, pass-through and jurisdiction alerts", async () => {
  const r = await call("BNK-028");
  assert.deepEqual([...new Set(r.alerts.map((a) => a.type))].sort(), [
    "HIGH_RISK_JURISDICTION",
    "PASS_THROUGH",
    "STRUCTURING",
  ]);
});
test("INS-022 chain ladder reserve", async () => {
  const r = await call("INS-022");
  near(r.developmentFactors[0].factor, 1.8209, 0.0001);
  near(r.totalReserve, 2996.13, 0.05);
});
test("INS-009 average clause and excess ordering", async () => {
  const r = await call("INS-009");
  assert.equal(r.payable, 430000);
});
test("AIL-012 AUC and accuracy paradox", async () => {
  const r = await call("AIL-012");
  assert.ok(r.rocAuc > 0.9);
});
test("AIL-007/009/011 are reproducible per seed", async () => {
  const a = await call("AIL-007", { seed: "1" }),
    b = await call("AIL-007", { seed: "1" }),
    c = await call("AIL-007", { seed: "2" });
  assert.equal(a.reproducibilityHash, b.reproducibilityHash);
  assert.notEqual(a.reproducibilityHash, c.reproducibilityHash);
  const k = await call("AIL-011");
  assert.equal(k.clusters.length, 3);
  assert.ok(k.silhouette > 0.5);
});
test("AIL-027 numeric contradiction and invented fact flagged", async () => {
  const r = await call("AIL-027");
  assert.deepEqual(
    r.claims.map((c) => c.status),
    ["supported", "supported", "contradicted (numbers disagree)", "unsupported"],
  );
});
test("AIL-031 detects drift in shifted data", async () => {
  const r = await call("AIL-031");
  assert.ok(r.psi > 0.1);
  assert.equal(r.ks.driftAtAlpha05, true);
});
test("RM-023 fixity: altered and missing files found", async () => {
  const r = await call("RM-023");
  assert.deepEqual(
    [r.summary.intact, r.summary.altered, r.summary.missing, r.summary.unlisted],
    [1, 1, 1, 1],
  );
  assert.equal(r.passed, false);
});
test("RM-010 legal hold blocks disposal", async () => {
  const r = await call("RM-010");
  assert.ok(r.onHold.includes("R3"));
  assert.ok(!r.disposalAuthorisationList.includes("R3"));
  assert.ok(r.unscheduled.includes("R5"));
});
