import test from "node:test";
import assert from "node:assert/strict";
import { call } from "./helpers.mjs";
const fact = (n) => (n <= 1 ? 1 : n * fact(n - 1));
test("PAD-101 budget execution: pace flags, projection and virement policy cap", async () => {
  const r = await call("PAD-101");
  const m = Object.fromEntries(r.lines.map((x) => [x.vote, x]));
  assert.equal(m.Salaries.status, "on track");
  assert.equal(m.Utilities.status, "OVERSPENDING pace");
  assert.match(m.Training.status, /UNDERSPENDING/);
  assert.equal(m.Utilities.projectedYearEnd, 1875000);
  assert.equal(r.virement.policyCap, 200000);
  assert.equal(r.virement.approvable, false);
  const ok = await call("PAD-101", {
    virement: { from: "Training", to: "Utilities", amount: 150000 },
  });
  assert.equal(ok.virement.approvable, true);
});
test("PAD-102 procurement: threshold method, evaluation weights and technical pass mark", async () => {
  const r = await call("PAD-102");
  assert.match(r.method, /restricted tender/);
  assert.equal(r.minimumAdvertisingDays, 14);
  const m = Object.fromEntries(r.evaluation.map((x) => [x.bidder, x]));
  assert.equal(m["Gamma Ltd"].technicallyResponsive, false);
  assert.equal(m.BetaSupplies.financialScore, 100);
  assert.ok(Math.abs(m.AlphaTech.combined - (0.7 * 82 + 0.3 * (3800000 / 4200000) * 100)) < 0.02);
  assert.equal(r.recommendedAward, "AlphaTech");
  const small = await call("PAD-102", { value: 100000 });
  assert.match(small.method, /quotations/);
  const sole = await call("PAD-102", { singleSource: "yes" });
  assert.match(sole.method, /single-source/i);
});
test("PAD-103 stakeholder grid: quadrants and risk of powerful resistant parties", async () => {
  const r = await call("PAD-103");
  const q = r.quadrants;
  assert.deepEqual(q["Manage closely"].sort(), ["Parents Association", "Principal"]);
  assert.deepEqual(q["Keep satisfied"], ["County Education Board"]);
  assert.deepEqual(q["Keep informed"], ["Local suppliers"]);
  assert.deepEqual(q.Monitor, ["Media"]);
  assert.equal(
    r.plan.find((p) => p.stakeholder === "Parents Association").risk,
    "HIGH: powerful and resistant",
  );
});
test("PAD-104 CPM: duration, critical path, float and crash analysis", async () => {
  const r = await call("PAD-104");
  assert.equal(r.projectDuration, 16);
  assert.equal(r.criticalPath, "A > B > D > F");
  const a = Object.fromEntries(r.activities.map((x) => [x.id, x]));
  assert.equal(a.C.totalFloat, 2);
  assert.equal(a.E.totalFloat, 4);
  assert.equal(r.crashAnalysis.saved, 2);
  const nc = await call("PAD-104", { crashActivity: "E" });
  assert.equal(nc.crashAnalysis.saved, 0);
  await assert.rejects(
    call("PAD-104", {
      activities: [
        { id: "A", name: "a", d: 1, pre: ["B"] },
        { id: "B", name: "b", d: 1, pre: ["A"] },
      ],
    }),
    /cycle/,
  );
});
test("PAD-105 performance contract: weighted score by hand and rating band", async () => {
  const r = await call("PAD-105");
  const hand =
    0.3 * ((88 / 85) * 100) +
    0.25 * ((31 / 40) * 100) +
    0.15 * Math.min(120, (5 / 4) * 100) +
    0.2 * ((82 / 95) * 100) +
    0.1 * 0;
  assert.ok(Math.abs(r.compositeScore - hand) < 0.1, `${r.compositeScore} vs ${hand}`);
  assert.equal(r.rating, "Very good");
  assert.equal(r.biggestDrags[0].startsWith("Audit queries unresolved"), true);
  await assert.rejects(
    call("PAD-105", {
      indicators: [{ name: "x", weight: 50, target: 1, actual: 1, better: "higher" }],
    }),
    /weights must total 100/,
  );
});
test("OFF-101 mail merge: conditional block, formatters, per-row failure", async () => {
  const r = await call("OFF-101");
  assert.equal(r.generated, 2);
  assert.equal(r.failed, 1);
  assert.match(r.letters[0].text, /Dear Mr OTIENO/);
  assert.match(r.letters[0].text, /KES 15,500\.00/);
  assert.match(r.letters[0].text, /OVERDUE/);
  assert.doesNotMatch(r.letters[1].text, /OVERDUE/);
  assert.match(r.issues[0].error, /missing field "title"/);
});
test("OFF-102 minutes tracker: overdue computed against the reference date", async () => {
  const r = await call("OFF-102");
  assert.equal(r.actions.length, 4);
  assert.equal(r.actions[1].status, "OVERDUE by 6d");
  assert.equal(r.actions[0].daysToDue, 10);
  assert.equal(r.summary.withoutDeadline, 1);
  assert.deepEqual(r.apologies, ["Njeri"]);
  assert.equal(r.loadPerOwner.Mwangi, 2);
  const soon = await call("OFF-102", { asOf: "2026-11-01" });
  assert.equal(soon.actions[0].status, "DUE SOON");
});
test("OFF-103 typing test: WPM definitions and edit-distance accuracy", async () => {
  const r = await call("OFF-103");
  assert.equal(r.errors.total, r.errors.substitutions + r.errors.omissions + r.errors.insertions);
  assert.ok(Math.abs(r.netWpm - (r.grossWpm - r.errors.total / 0.3)) < 0.2);
  assert.equal(r.result, "FAIL");
  const perfect = await call("OFF-103", {
    typed: "The quick brown fox jumps over the lazy dog near the river bank.",
    seconds: 12,
  });
  assert.equal(perfect.errors.total, 0);
  assert.equal(perfect.accuracyPct, 100);
  assert.equal(perfect.result, "PASS");
});
test("OFF-104 document audit: compliant letter passes; wrong close, date and missing parts fail", async () => {
  assert.equal((await call("OFF-104")).compliant, true);
  const bad = await call("OFF-104", {
    doc: {
      parts: ["letterhead", "date", "body"],
      ref: "bad",
      date: "5/11/2026",
      salutation: "Dear Mr Otieno",
      close: "Yours faithfully",
      pageNumbers: false,
      lineSpacing: 2.5,
      fontPt: 9,
      pages: 1,
    },
  });
  const rules = bad.findings.map((f) => f.rule);
  for (const x of [
    "required parts",
    "reference number",
    "date format",
    "salutation/close pairing",
    "font size",
    "line spacing",
  ])
    assert.ok(rules.includes(x), x);
});
test("OFF-105 travel claim: lodging cap, meal deduction, mileage and total", async () => {
  const r = await call("OFF-105");
  assert.equal(r.days, 4);
  assert.equal(r.nights, 3);
  assert.equal(r.lodging[1].allowed, 8000);
  assert.equal(r.lodging[2].allowed, 0);
  assert.equal(r.mileage.amount, 28800);
  assert.equal(r.incidental, 3200);
  assert.equal(r.mealAllowance, Math.round(3500 * 4 - (2 * 3500) / 3));
  assert.equal(
    r.totalClaim,
    Math.round(7600 + 8000 + 0 + (3500 * 4 - 7000 / 3) + 3200 + 28800 + 2000),
  );
});
test("OFF-106 Erlang C: probability of waiting matches the formula; minimum agents meet the SL target", async () => {
  const r = await call("OFF-106");
  const A = 6,
    ec = (N) => {
      let s = 0;
      for (let k = 0; k < N; k++) s += A ** k / fact(k);
      const t = (A ** N / fact(N)) * (N / (N - A));
      return t / (s + t);
    };
  for (const o of r.options)
    assert.ok(Math.abs(o.probabilityWaitPct - ec(o.agentsOnPhone) * 100) < 0.1);
  assert.equal(r.offeredLoadErlangs, 6);
  const best = r.options.find((o) => o.agentsOnPhone === r.minimumAgentsOnPhone);
  assert.ok(best.serviceLevelPct >= 80 && best.occupancyPct <= 85);
  assert.ok(
    r.options.find((o) => o.agentsOnPhone === r.minimumAgentsOnPhone - 1).serviceLevelPct < 80 ||
      r.options.find((o) => o.agentsOnPhone === r.minimumAgentsOnPhone - 1).occupancyPct > 85,
  );
});
test("RM-101 classification scheme: orphan, duplicate code and keyword classification", async () => {
  const r = await call("RM-101");
  const p = r.issues.map((x) => x.problem).join("|");
  assert.match(p, /orphan: parent 300\/1/);
  assert.match(p, /duplicate code/);
  assert.equal(r.valid, false);
  assert.equal(r.classification[0].suggested, "200/1 Budgets");
  assert.equal(r.classification[2].suggested, null);
});
test("RM-102 Dublin Core audit: score arithmetic, vocab and date checks, duplicate id", async () => {
  const r = await call("RM-102");
  assert.equal(r.records[0].score, 83);
  assert.ok(r.records[1].problems.some((p) => /mandatory "title" missing/.test(p)));
  assert.ok(r.records[1].problems.some((p) => /not ISO 8601/.test(p)));
  assert.ok(r.records[1].problems.some((p) => /not in controlled list/.test(p)));
  assert.ok(r.records[2].problems.some((p) => /duplicated/.test(p)));
});
test("RM-103 file tracking: overdue, lost-in-transit and impossible-movement detection", async () => {
  const r = await call("RM-103");
  const m = Object.fromEntries(r.files.map((x) => [x.file, x]));
  assert.equal(m["F-102"].status, "OVERDUE by 11d");
  assert.equal(m["F-103"].holder, "Bursar");
  assert.equal(m["F-103"].status, "on loan");
  assert.match(m["F-105"].status, /POSSIBLY LOST/);
  assert.equal(r.anomalies.length, 2);
  assert.equal(m["F-101"].location, "Registry");
});
test("RM-104 storage planner: shelf arithmetic, year-1 boxes, exhaustion year", async () => {
  const r = await call("RM-104");
  assert.equal(r.boxesPerShelf, 10);
  assert.equal(r.currentCapacity, 4000);
  assert.equal(r.usableCapacityAtCap, 3400);
  assert.equal(r.projection[0].boxes, 2400 + 520 - 150);
  assert.equal(r.spaceExhaustedInYear, 3);
  assert.ok(r.additionalBaysNeeded > 0);
});
test("RM-105 vital records risk: ranking and mitigation weights", async () => {
  const r = await call("RM-105");
  assert.deepEqual(
    r.ranking.map((x) => x.series),
    ["Title deeds", "Student transcripts", "Routine memos"],
  );
  assert.equal(r.ranking[0].mitigationPct, 25);
  assert.equal(r.ranking[0].priority, "CRITICAL");
  assert.equal(r.ranking[2].priority, "LOW");
  assert.ok(r.ranking[0].actions.includes("store a duplicate off-site"));
});
test("RM-106 OCR quality: CER/WER by hand and scan spec failures", async () => {
  const r = await call("RM-106");
  assert.equal(r.characterErrorRatePct, 5.48);
  assert.equal(r.wordErrorRatePct, 36.36);
  assert.equal(r.wrongWords.length, 4);
  assert.equal(r.scanSpecCompliant, false);
  assert.equal(r.scanProblems.length, 3);
  const perfect = await call("RM-106", {
    ocr: "The Registrar certifies that Wanjiru Kamau completed the Diploma in 2025.",
    scan: { dpi: 400, bitDepth: 8, colour: "grey", format: "TIFF", compression: "lossless" },
  });
  assert.equal(perfect.characterErrorRatePct, 0);
  assert.equal(perfect.scanSpecCompliant, true);
});
