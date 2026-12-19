import test from "node:test";
import assert from "node:assert/strict";
import { call } from "./helpers.mjs";
test("GDL-101 colour conversion and triadic harmony rotate hue by 120 degrees", async () => {
  const r = await call("GDL-101");
  assert.deepEqual(r.rgb, [30, 111, 184]);
  assert.equal(r.hsl.h, 208.4);
  assert.deepEqual(r.palette, ["#1E6FB8", "#B81E6F", "#6FB81E"]);
  const comp = await call("GDL-101", { color: "#FF0000", harmony: "complementary" });
  assert.deepEqual(comp.palette, ["#FF0000", "#00FFFF"]);
  assert.deepEqual((await call("GDL-101", { color: "#000000" })).cmykNaive, [0, 0, 0, 100]);
  await assert.rejects(call("GDL-101", { color: "blue" }), /hex/);
});
test("GDL-102 print readiness: A4 at 300 dpi and bleed shortfall", async () => {
  const r = await call("GDL-102");
  assert.equal(r.effectiveDpi, 300);
  assert.equal(r.verdict, "OK for print");
  assert.deepEqual(r.canvasWithBleed_mm, [216, 303]);
  assert.deepEqual(r.pixelsNeededWithBleed, [2552, 3579]);
  assert.deepEqual(r.pixelsShortfall, [72, 71]);
  assert.equal(r.uncompressedFileMB, Math.round(((2480 * 3508 * 4) / 1048576) * 10) / 10);
  const low = await call("GDL-102", { widthPx: 800, heightPx: 1123 });
  assert.match(low.verdict, /TOO LOW|ACCEPTABLE/);
});
test("GDL-103 type scale: major third steps and baseline-snapped line heights", async () => {
  const r = await call("GDL-103");
  const s = Object.fromEntries(r.scale.map((x) => [x.step, x]));
  assert.equal(s[0].px, 16);
  assert.equal(s[1].px, 20);
  assert.equal(s[2].px, 25);
  assert.ok(Math.abs(s[5].px - 16 * 1.25 ** 5) < 0.01);
  for (const x of r.scale) assert.equal(x.lineHeightPx % 4, 0);
  assert.match(r.css, /--step-p1:1.25rem/);
});
test("GDL-104 grid: column width formula and alignment verdicts", async () => {
  const r = await call("GDL-104");
  assert.equal(r.columnWidth, (794 - 96 - 11 * 16) / 12);
  assert.equal(r.columns[11].x, 48 + 11 * (43.5 + 16));
  assert.deepEqual(r.misaligned, ["Sidebar", "Body"]);
  assert.equal(r.elements[0].spans, 12);
  assert.equal(r.elements[0].aligned, true);
});
test("GDL-105 imposition: 21-up rotated, sheet count and waste by hand", async () => {
  const r = await call("GDL-105");
  assert.equal(r.upPerSheet, 21);
  assert.equal(r.orientation, "rotated 90°");
  assert.equal(r.sheetsForQuantity, Math.ceil(5000 / 21));
  assert.equal(r.wasteSheets, Math.ceil(239 * 0.05) + 50);
  assert.equal(r.costs.plates, 7200);
  assert.ok(Math.abs(r.quote - r.costs.total / 0.75) < 2);
  await assert.rejects(call("GDL-105", { pieceW: 500 }), /does not fit/);
});
test("GDL-106 Bezier: tight bounding box and arc length against numeric integration", async () => {
  const r = await call("GDL-106");
  assert.deepEqual(r.boundingBox, { x: [20, 200], y: [37.5, 120] });
  const P = [
      [20, 120],
      [60, 10],
      [160, 10],
      [200, 120],
    ],
    at = (t) =>
      [0, 1].map(
        (k) =>
          (1 - t) ** 3 * P[0][k] +
          3 * (1 - t) ** 2 * t * P[1][k] +
          3 * (1 - t) * t * t * P[2][k] +
          t ** 3 * P[3][k],
      );
  let len = 0,
    prev = at(0);
  for (let k = 1; k <= 20000; k++) {
    const p = at(k / 20000);
    len += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    prev = p;
  }
  assert.ok(Math.abs(r.arcLength - len) < 0.05, `${r.arcLength} vs ${len}`);
  assert.equal(r.controlHullBox.y[0], 10);
  assert.ok(r.maxCurvature.minRadius > 0);
});
test("GDL-107 accessibility: WCAG contrast ratio of black on white is 21 and #767676 passes AA", async () => {
  const r = await call("GDL-107");
  assert.equal(r.contrast[0].ratio, 4.54);
  assert.equal(r.contrast[0].normalTextAA, true);
  assert.equal(r.contrast[2].verdict, "FAIL");
  const bw = await call("GDL-107", { pairs: [{ fg: "#000000", bg: "#FFFFFF", label: "bw" }] });
  assert.equal(bw.contrast[0].ratio, 21);
  assert.equal(bw.contrast[0].verdict, "AAA");
  assert.ok(
    r.colourBlindConflicts.some(
      (c) =>
        c.vision === "deuteranopia" &&
        c.colours.includes("#D32F2F") &&
        c.colours.includes("#388E3C"),
    ),
  );
});
test("GDL-108 logo rules: minimum size, aspect distortion, clear-space intrusion", async () => {
  const r = await call("GDL-108");
  assert.equal(r.logoAspectRatio, 3);
  assert.equal(r.results[0].compliant, true);
  assert.equal(r.results[0].clearSpaceRequired, 3.33);
  const bad = await call("GDL-108", {
    placements: [
      {
        id: "Badge",
        medium: "print",
        w: 15,
        h: 7,
        x: 1,
        y: 1,
        neighbours: [{ name: "Text", x: 16, y: 1, w: 10, h: 5 }],
      },
    ],
  });
  const v = bad.results[0].violations.join("|");
  assert.match(v, /below minimum/);
  assert.match(v, /aspect ratio distorted/);
  assert.match(v, /intrudes/);
  assert.match(v, /edge/);
});
test("ATT-101 logbook audit: union of overlapping entries, lunch deduction, bad times, gaps", async () => {
  const r = await call("ATT-101");
  assert.equal(r.totalHoursLogged, 31);
  assert.equal(r.unsignedHours, 4);
  assert.ok(r.issues.some((x) => /overlap/.test(x)));
  assert.ok(r.issues.some((x) => /not after start/.test(x)));
  assert.deepEqual(r.missingWeekdays, ["2026-09-10"]);
  assert.equal(r.completionPct, 7.8);
});
test("ATT-102 supervisor aggregation: weighted rubric by hand, bias removal, disagreement flag", async () => {
  const r = await call("ATT-102");
  const w = [0.3, 0.2, 0.15, 0.2, 0.15],
    s1 = [85, 90, 80, 75, 88].reduce((a, v, k) => a + v * w[k], 0);
  assert.ok(Math.abs(r.students[0].workplace - s1) < 0.06);
  assert.ok(r.students[1].flag.startsWith("REVIEW"));
  assert.equal(r.students[0].flag, "");
  const bias = r.assessorMeans.leniencyBiasPoints;
  assert.ok(bias > 5);
  const S = r.students[0];
  assert.ok(
    Math.abs(
      S.moderatedComposite - (0.6 * (S.workplace - bias / 2) + 0.4 * (S.institution + bias / 2)),
    ) < 0.15,
  );
  await assert.rejects(call("ATT-102", { criteria: [{ name: "a", weight: 90 }] }), /total 100/);
});
test("ATT-103 competency matrix: coverage, thin evidence and rotation recommendation", async () => {
  const r = await call("ATT-103");
  assert.equal(r.students[0].coveragePct, 40);
  assert.deepEqual(r.students[0].competent, ["C1", "C3"]);
  assert.deepEqual(r.students[0].insufficientEvidence, ["C4 (1/2)"]);
  assert.equal(r.students[1].status, "on track");
  assert.ok(r.students[1].recommendedRotation.includes("Network team"));
  assert.equal(r.students[2].status, "AT RISK");
});
test("ATT-104 attendance: late/absent counts, weekday pattern, risk classes", async () => {
  const r = await call("ATT-104");
  const s1 = r.students[0],
    s2 = r.students[1];
  assert.equal(s1.lateDays, 6);
  assert.equal(s1.avgMinutesLate, 33.3);
  assert.equal(s2.attendancePct, 80);
  assert.deepEqual(s2.absencesByWeekday, { Mon: 2 });
  assert.match(s2.patternNote, /Mon/);
  const run = await call("ATT-104", {
    records: { S9: { "2026-09-07": "08:00", "2026-09-08": "08:00" } },
  });
  assert.equal(run.students[0].longestAbsenceRun, 8);
  assert.equal(run.students[0].risk, "HIGH");
});
test("ATT-105 Gale-Shapley: stable, capacity respected, student-optimal", async () => {
  const r = await call("ATT-105");
  assert.equal(r.stable, true);
  assert.deepEqual(r.blockingPairs, []);
  const load = {};
  for (const p of r.placements) load[p.host] = (load[p.host] || 0) + 1;
  assert.ok(load.Bank <= 2 && load.Hospital <= 1 && load.Factory <= 2);
  assert.equal(r.unplaced.length, 0);
  assert.equal(r.placements.find((p) => p.student === "Chao").host, "Hospital");
  await assert.rejects(
    call("ATT-105", {
      hosts: { Bank: { capacity: 1, prefers: ["Amina", "Brian", "Chao", "Dee", "Eli"] } },
    }),
    /capacity/,
  );
});
test("ATT-106 report similarity: copied pair flagged, unrelated pair not", async () => {
  const r = await call("ATT-106");
  assert.equal(r.pairs[0].pair, "S1 vs S2");
  assert.equal(r.pairs[0].flag, "SUSPECT: investigate");
  assert.equal(r.pairs.find((p) => p.pair === "S1 vs S3").similarityPct, 0);
  assert.ok(r.pairs[0].containmentPct >= r.pairs[0].similarityPct);
});
test("ATT-107 route planner: 2-opt never worse than nearest neighbour, tour visits every site once", async () => {
  const r = await call("ATT-107");
  assert.ok(r.totalKm <= r.nearestNeighbourKm + 1e-9);
  assert.ok(r.totalKm <= r.vsListedOrderKm);
  assert.equal(r.order[0], "College");
  assert.equal(r.order.at(-1), "College");
  assert.equal(new Set(r.order.slice(0, -1)).size, 7);
  assert.ok(Math.abs(r.legs.reduce((s, l) => s + l.km, 0) - r.totalKm) < 0.5);
  const d = await call("ATT-107", {
    sites: [
      { name: "A", lat: 0, lng: 1 },
      { name: "B", lat: 0, lng: 2 },
    ],
    start: { name: "S", lat: 0, lng: 0 },
    returnToStart: "no",
  });
  assert.deepEqual(d.order, ["S", "A", "B"]);
  assert.ok(Math.abs(d.totalKm - 222.4) < 0.5);
});
test("ATT-108 completion forecast: pace, projected finish and risk scoring", async () => {
  const r = await call("ATT-108");
  assert.equal(r.highRisk[0], "S2");
  const s2 = r.students.find((x) => x.student === "S2");
  assert.equal(s2.hoursLogged, 84);
  assert.equal(s2.riskScore, 100);
  assert.ok(s2.weeksOfSlack < 0);
  assert.equal(r.students.find((x) => x.student === "S1").risk, "LOW");
  const pace = (30 * 1 + 24 * 2 + 18 * 3 + 12 * 4) / 10;
  assert.equal(s2.recentWeightedPaceHrsPerWeek, pace);
});
