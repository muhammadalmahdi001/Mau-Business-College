import test from "node:test";
import assert from "node:assert/strict";
import { call } from "./helpers.mjs";
test("SDL-101 lexer tokenises with line/column and token classes", async () => {
  const r = await call("SDL-101");
  assert.equal(r.tokenCount, 22);
  assert.deepEqual(
    r.tokens.slice(0, 3).map((t) => t.type),
    ["KEYWORD", "IDENT", "OP"],
  );
  assert.equal(r.tokens[7].text, "12.5");
  assert.equal(r.tokens[7].type, "NUMBER");
});
test("SDL-102 sorting lab: counts, correctness, stability of each algorithm", async () => {
  const r = await call("SDL-102");
  const m = Object.fromEntries(r.results.map((x) => [x.algorithm, x]));
  assert.ok(Object.values(m).every((x) => x.correct));
  assert.equal(m.bubble.stable, true);
  assert.equal(m.merge.stable, true);
  assert.equal(m.selection.stable, false);
  assert.ok(m.selection.moves <= 199);
  assert.ok(m.merge.comparisons < m.bubble.comparisons / 5);
  const s = await call("SDL-102", { data: [3, 1, 2], n: 3 });
  assert.equal(s.results.find((x) => x.algorithm === "bubble").comparisons, 3);
});
test("SDL-103 SQL engine: join, group, aggregate", async () => {
  const r = await call("SDL-103");
  assert.deepEqual(
    r.rows.map((x) => x.course),
    ["Banking", "ICT"],
  );
  assert.equal(r.rows[0]["avg(score)"], 91);
  assert.equal(r.rows[1]["count(*)"], 3);
  assert.ok(r.plan.some((p) => /JOIN/.test(p)));
});
test("SDL-104 normalisation: candidate key, partial dependencies, highest NF", async () => {
  const r = await call("SDL-104");
  assert.deepEqual(r.candidateKeys, ["StudentID, CourseCode"]);
  assert.equal(r.highestNormalForm, "1NF");
  assert.equal(r.violations["2NF_partialDependencies"].length, 2);
});
test("SDL-105 semver resolver backtracks to a consistent lockfile", async () => {
  const r = await call("SDL-105");
  assert.equal(r.resolved, true);
  assert.equal(r.lockfile.util, "2.4.2");
  assert.equal(r.installOrder[0], "util@2.4.2");
  assert.ok(r.backtrackedConflicts.length >= 1);
});
test("SDL-106 JSON Schema validator: pass, fail and wrongly-accepted contract", async () => {
  const r = await call("SDL-106");
  assert.equal(r.summary.matched, 3);
  assert.equal(r.summary.mismatched, 1);
  assert.ok(
    r.results[1].errors.some((e) => e.path === "$.units[0].mark" && /maximum/.test(e.message)),
  );
  assert.ok(r.results[2].errors.some((e) => /pattern/.test(e.message)));
});
test("SDL-107 complexity analyser: cyclomatic complexity counted by hand", async () => {
  const r = await call("SDL-107");
  const g = r.functions.find((x) => x.function === "grade");
  assert.equal(g.cyclomatic, 12);
  assert.equal(r.functions.find((x) => x.function === "add").cyclomatic, 1);
  assert.equal(r.worst, "grade");
});
test("SDL-108 three-way merge: independent edits merge, clashing edits conflict", async () => {
  const ok = await call("SDL-108");
  assert.equal(ok.clean, true);
  assert.equal(ok.conflicts, 0);
  const bad = await call("SDL-108", {
    ours: "a\nOURS\nc",
    theirs: "a\nTHEIRS\nc",
    base: "a\nb\nc",
  });
  assert.equal(bad.clean, false);
  assert.equal(bad.conflicts, 1);
  assert.match(bad.mergedText, /<<<<<<<[\s\S]*OURS[\s\S]*=======[\s\S]*THEIRS[\s\S]*>>>>>>>/);
});
test("SDL-109 diff/patch: patch reproduces the new text and refuses a wrong base", async () => {
  const r = await call("SDL-109");
  assert.equal(r.patchReproducesNewText, true);
  assert.match(r.patchAgainstDifferentBase, /REJECTED/);
  assert.equal(r.linesAdded + r.linesRemoved + r.linesUnchanged * 0, 6);
});
test('SDL-110 automata: NFA accepts strings ending in "ab", DFA equivalent', async () => {
  const r = await call("SDL-110");
  const acc = Object.fromEntries(r.results.map((x) => [x.input, x.accepted]));
  assert.equal(acc.ab, true);
  assert.equal(acc.aab, true);
  assert.equal(acc.ba, false);
  assert.equal(acc.abb, false);
  assert.equal(acc[""], false);
  assert.equal(r.dfaStateCount, 3);
});
test("SDL-111 rate limiters: fixed window boundary burst, sliding log never exceeds limit", async () => {
  const r = await call("SDL-111");
  const m = Object.fromEntries(r.results.map((x) => [x.algorithm, x]));
  assert.equal(m["sliding-log"].exceedsLimitInSomeWindow, false);
  assert.equal(m["fixed-window"].exceedsLimitInSomeWindow, true);
  assert.ok(m["sliding-log"].worstBurstInAnyWindow <= 10);
  assert.ok(Object.values(m).every((x) => x.accepted + x.rejected === r.requests));
});
test("SDL-112 cache simulator: totals add up and eviction counts are consistent", async () => {
  const r = await call("SDL-112");
  for (const p of r.results) {
    assert.equal(p.hits + p.misses, r.requests);
    assert.equal(p.coldMisses + p.capacityMisses + p.expiredMisses, p.misses);
  }
  assert.equal(
    r.results.find((x) => x.policy === r.best).hitRatioPct,
    Math.max(...r.results.map((x) => x.hitRatioPct)),
  );
});
test("SDL-113 function points and COCOMO: hand-checked arithmetic", async () => {
  const r = await call("SDL-113");
  assert.equal(r.breakdown.find((x) => x.type === "EI").points, 46);
  assert.equal(r.unadjustedFp, 175);
  assert.equal(r.valueAdjustmentFactor, 1.03);
  assert.equal(r.adjustedFp, 180.3);
  assert.ok(Math.abs(r.cocomo.effortPersonMonths - 2.4 * r.estimatedKloc ** 1.05) < 0.1);
});
test("SDL-114 lock manager finds the T1/T2 deadlock and picks the youngest as victim", async () => {
  const r = await call("SDL-114");
  assert.equal(r.deadlock, true);
  assert.deepEqual(r.waitForEdges, ["T1 -> T2", "T2 -> T1"]);
  assert.equal(r.victim, "T2");
  assert.ok(r.log.includes("T3 COMMIT (releases all)"));
});
