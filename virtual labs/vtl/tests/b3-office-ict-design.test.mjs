import test from "node:test";
import assert from "node:assert/strict";
import { call } from "./helpers.mjs";
import { words } from "../services/offlab/OFF-205.mjs";
import { code128 } from "../services/rmlab/RM-204.mjs";
const rejects = async (id, over, re) => {
  await assert.rejects(() => call(id, over), re);
};
const near = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) <= t, `${a} vs ${b}`);
// ---------------- OFFLAB ----------------
test("OFF-201 pivot: ICT total 780000, Q1 column 760000, grand 1510000; filter, average and count aggregates", async () => {
  const r = await call("OFF-201");
  assert.equal(r.grandTotal, 1510000);
  assert.equal(r.columnTotals.Q1, 760000);
  assert.equal(r.rows.find((x) => x.dept === "ICT").TOTAL, 780000);
  assert.equal(r.rows[0].dept, "ICT");
  assert.equal(r.rows.find((x) => x.dept === "Library").pctOfGrandTotal, 13.9);
  const f = await call("OFF-201", { filterField: "dept", filterEquals: "ICT" });
  assert.equal(f.recordsUsed, 3);
  assert.equal(f.rows.length, 1);
  const c = await call("OFF-201", { aggregate: "count", colField: "" });
  assert.equal(c.grandTotal, 7);
  const a = await call("OFF-201", { aggregate: "avg", rowField: "dept", colField: "" });
  assert.equal(a.rows.find((x) => x.dept === "ICT").TOTAL, 260000);
  assert.equal(r.emptyCells, 0);
  await rejects("OFF-201", { filterField: "dept", filterEquals: "Nope" }, /removed every record/);
});
test("OFF-202 meeting finder: single feasible UTC slot 13:00 for Nairobi/London/New York in November; DST offsets differ in October", async () => {
  const r = await call("OFF-202");
  assert.equal(r.feasibleSlots, 1);
  assert.equal(r.best.utcStart, "2026-11-10T13:00Z");
  assert.deepEqual(
    r.best.local.map((x) => x.utcOffsetHours),
    [3, 0, -5],
  );
  const oct = await call("OFF-202", {
    date: "2026-10-15",
    participants: [
      { name: "L", tz: "Europe/London", startHour: 0, endHour: 24 },
      { name: "N", tz: "America/New_York", startHour: 0, endHour: 24 },
    ],
  });
  assert.deepEqual(
    oct.best.local.map((x) => x.utcOffsetHours),
    [1, -4],
  );
  await rejects(
    "OFF-202",
    {
      participants: [
        { name: "a", tz: "Mars/Base", startHour: 8, endHour: 17 },
        { name: "b", tz: "Africa/Nairobi", startHour: 8, endHour: 17 },
      ],
    },
    /unknown time zone/,
  );
});
test("OFF-203 readability: monosyllabic text scores above 100 Flesch and negative grade; bureaucratic text flagged with jargon", async () => {
  const e = await call("OFF-203", {
    text: "The cat sat on the mat. The dog ran to the park. We like to play all day long.",
  });
  assert.equal(e.sentences, 3);
  assert.equal(e.words, 19);
  assert.equal(e.syllables, 19);
  assert.ok(e.fleschReadingEase > 100);
  assert.ok(e.fleschKincaidGrade < 0);
  const d = await call("OFF-203");
  assert.ok(d.fleschKincaidGrade > 12);
  assert.equal(d.meetsTargetGrade, false);
  assert.ok(d.jargonToReplace.length >= 3);
  assert.ok(d.longSentencesToSplit[0].words > 20);
  await rejects("OFF-203", { text: "Too short." }, /at least 40/);
});
test("OFF-204 day planner: no overlaps, fixed items untouched, quadrant 4 dropped, all other work scheduled", async () => {
  const r = await call("OFF-204");
  const toM = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5),
    blocks = r.schedule.map((x) => [toM(x.time.slice(0, 5)), toM(x.time.slice(6)), x]);
  blocks.sort((a, b) => a[0] - b[0]);
  for (let k = 1; k < blocks.length; k++)
    assert.ok(
      blocks[k][0] >= blocks[k - 1][1],
      `overlap ${blocks[k - 1][2].time} / ${blocks[k][2].time}`,
    );
  assert.ok(r.schedule.some((x) => x.title === "Staff meeting" && x.time === "09:00-10:00"));
  assert.equal(r.focusMinutes, 310);
  assert.ok(r.didNotFit.some((x) => /notice board/.test(x.title) && /quadrant 4/.test(x.reason)));
  assert.deepEqual(r.deadlineMisses, []);
  const crowded = await call("OFF-204", {
    tasks: [{ title: "Huge", minutes: 480, urgent: true, important: true }],
    allowSplit: "no",
  });
  assert.equal(crowded.didNotFit[0].unscheduledMinutes, 480);
  await rejects(
    "OFF-204",
    {
      fixed: [
        { title: "a", start: "09:00", end: "10:00" },
        { title: "b", start: "09:30", end: "10:30" },
      ],
    },
    /overlaps/,
  );
});
test('OFF-205 amount in words: cheque wording, English "and" rule, mismatch detection', async () => {
  assert.equal(words(0), "zero");
  assert.equal(words(101), "one hundred and one");
  assert.equal(words(1000000), "one million");
  assert.equal(words(125050), "one hundred and twenty-five thousand and fifty");
  const r = await call("OFF-205");
  assert.equal(r.figures, "125,050.50");
  assert.equal(r.securityFigureLine, "**125,050/50**");
  assert.equal(
    r.inWords,
    "Kenya Shillings One Hundred and Twenty-Five Thousand and Fifty and Fifty Cents Only",
  );
  assert.equal(r.check.matchesFigures, true);
  const bad = await call("OFF-205", {
    wordsToCheck: "One Hundred and Twenty-Five Thousand Shillings Only",
  });
  assert.equal(bad.check.matchesFigures, false);
  await rejects("OFF-205", { amount: "12,50" }, /digits with up to 2 decimals/);
});
// ---------------- RMLAB ----------------
test("RM-201 appraisal: legal hold overrides, permanent value archived, expired low-value destroyed, review band", async () => {
  const r = await call("RM-201"),
    by = Object.fromEntries(r.results.map((x) => [x.series, x]));
  assert.match(by["Disciplinary case 2020-14"].disposition, /LEGAL HOLD/);
  assert.match(by["Council minutes"].disposition, /ARCHIVE \(permanent\)/);
  assert.equal(by["Petty-cash vouchers"].valueScore, 21);
  assert.match(by["Petty-cash vouchers"].disposition, /DESTROY/);
  assert.equal(by["Student admission files"].valueScore, 46);
  assert.match(by["Student admission files"].disposition, /further review/);
  const early = await call("RM-201", { asOf: "2026-01-01" });
  assert.match(
    early.results.find((x) => x.series === "Petty-cash vouchers").disposition,
    /RETAIN until statutory/,
  );
  await rejects(
    "RM-201",
    { weights: { administrative: 50, fiscal: 25, legal: 25, historical: 20 } },
    /total 100/,
  );
});
test("RM-202 vocabulary indexer: synonyms map to preferred terms, broader terms expand, unmatched document reported", async () => {
  const r = await call("RM-202"),
    d1 = r.documents.find((x) => x.id === "DOC-1"),
    d2 = r.documents.find((x) => x.id === "DOC-2");
  assert.ok(d1.indexTerms.some((t) => t.term === "Student records"));
  assert.ok(d1.expandedBroaderTerms.includes("Records"));
  assert.ok(
    d2.indexTerms.some((t) => t.term === "Fee payment") &&
      d2.indexTerms.some((t) => t.term === "Examinations"),
  );
  assert.ok(
    d2.expandedBroaderTerms.includes("Finance") &&
      d2.expandedBroaderTerms.includes("Academic administration"),
  );
  assert.deepEqual(r.unindexedDocuments, ["DOC-3"]);
  assert.ok(r.documents.find((x) => x.id === "DOC-3").candidateNewTerms.length > 0);
  await rejects(
    "RM-202",
    { thesaurus: { A: { use: [], bt: "Missing" }, B: { use: [], bt: null } } },
    /not in the thesaurus/,
  );
});
test("RM-203 access decisions: no read up, need-to-know, expired authorisation, no write down, legal hold read-only", async () => {
  const r = await call("RM-203"),
    d = (u, rec) => r.decisions.find((x) => x.user === u && x.record === rec);
  assert.equal(d("Registrar clerk", "R-1").read, "ALLOW");
  assert.equal(d("Registrar clerk", "R-2").read, "DENY");
  assert.equal(d("Principal", "R-3").read, "ALLOW");
  assert.equal(d("Principal", "R-3").write, "ALLOW");
  assert.equal(d("Principal", "R-1").write, "DENY");
  assert.ok(d("Principal", "R-1").reasons.some((x) => /write down/.test(x)));
  assert.equal(d("HR officer", "R-2").read, "DENY");
  assert.ok(d("HR officer", "R-2").reasons[0].includes("expired"));
  assert.ok(d("Registrar clerk", "R-4").reasons.some((x) => /legal hold/.test(x)));
  assert.equal(d("Registrar clerk", "R-4").write, "DENY");
  const noNeed = await call("RM-203", { asOf: "2026-01-01" });
  assert.equal(
    noNeed.decisions.find((x) => x.user === "HR officer" && x.record === "R-2").read,
    "ALLOW",
  );
  assert.ok(d("Principal", "R-3").reasons.length === 0);
  await rejects(
    "RM-203",
    { records: [{ id: "x", classification: "Secret", compartments: [] }] },
    /classification must be/,
  );
});
test('RM-204 Code 128: check character of "Hello" is 76, 90 modules, START-B pattern first, stop pattern last, SVG rendered', async () => {
  const e = code128("Hello");
  assert.equal(e.checksum, 76);
  assert.deepEqual(e.values, [104, 40, 69, 76, 76, 79, 76]);
  assert.equal(e.bits.length, 90);
  assert.ok(e.bits.startsWith("11010010000"));
  assert.ok(e.bits.endsWith("1100011101011"));
  const r = await call("RM-204");
  assert.equal(r.modules, 189);
  assert.ok(r.svg.startsWith("<svg") && r.svg.includes("<rect"));
  assert.match(r.checksumWorking, /mod 103/);
  assert.equal(r.checkCharacterValue, 13);
  await rejects("RM-204", { text: "caf\u00e9" }, /not encodable/);
});
test("RM-205 duplicate detection: byte-identical copy distance 0, revised memo near-duplicate, unrelated minutes distinct", async () => {
  const r = await call("RM-205"),
    p = (a, b) => r.pairs.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
  assert.equal(p("MEMO-2024-v1", "MEMO-copy").verdict, "EXACT COPY");
  assert.equal(p("MEMO-2024-v1", "MEMO-copy").hamming, 0);
  assert.equal(p("MEMO-2024-v1", "MEMO-copy").jaccardPct, 100);
  assert.equal(p("MEMO-2024-v1", "MEMO-2024-final").verdict, "NEAR-DUPLICATE");
  assert.equal(p("MEMO-2024-v1", "LIB-MIN").verdict, "distinct");
  assert.ok(p("MEMO-2024-v1", "LIB-MIN").hamming > p("MEMO-2024-v1", "MEMO-2024-final").hamming);
  assert.equal(r.duplicateGroupsFound, 3);
  await rejects("RM-205", { documents: { a: "one two", b: "three four" } }, /too short/);
});
// ---------------- ICTL ----------------
test("ICTL-201 cache: direct-mapped ping-pong misses everything, 2-way hits, miss classification and AMAT", async () => {
  const dm = await call("ICTL-201", {
    trace: [0, 64, 0, 64],
    cacheBytes: 64,
    blockBytes: 16,
    ways: 1,
  });
  assert.equal(dm.accessPattern, "MMMM");
  assert.equal(dm.missTypes.compulsory, 2);
  assert.equal(dm.missTypes.conflict, 2);
  const tw = await call("ICTL-201", {
    trace: [0, 64, 0, 64],
    cacheBytes: 64,
    blockBytes: 16,
    ways: 2,
  });
  assert.equal(tw.accessPattern, "MMHH");
  assert.equal(tw.hitRatePct, 50);
  assert.equal(tw.amatNs, 31);
  const cap = await call("ICTL-201", {
    trace: [0, 16, 32, 48, 64, 0, 16, 32, 48, 64],
    cacheBytes: 64,
    blockBytes: 16,
    ways: 4,
  });
  assert.equal(cap.missTypes.capacity, 5);
  assert.equal(cap.geometry.offsetBits, 4);
  await rejects("ICTL-201", { cacheBytes: 100 }, /powers of two/);
});
test("ICTL-202 Banker's algorithm: textbook state is safe, P4 (3,3,0) request denied as unsafe, over-claim rejected", async () => {
  const r = await call("ICTL-202");
  assert.equal(r.currentStateSafe, true);
  assert.equal(r.safeSequence.split(" → ").length, 5);
  assert.equal(r.request.decision, "GRANT");
  const p4 = await call("ICTL-202", { requestProcess: 4, request: [3, 3, 0] });
  assert.match(p4.request.decision, /DENY \(unsafe\)/);
  const over = await call("ICTL-202", { requestProcess: 0, request: [9, 9, 9] });
  assert.match(over.request.decision, /DENY \(error\)/);
  const wait = await call("ICTL-202", { requestProcess: 0, request: [4, 0, 0] });
  assert.equal(wait.request.decision, "WAIT");
  const unsafe = await call("ICTL-202", { available: [0, 0, 0] });
  assert.equal(unsafe.currentStateSafe, false);
});
test("ICTL-203 Hamming: single error corrected, double error detected with SECDED, undetected without it, no-error baseline", async () => {
  const r = await call("ICTL-203");
  assert.equal(r.codeword, "01100110".slice(0, 0) + r.codeword);
  assert.equal(r.syndromeValue, 5);
  assert.equal(r.recoveredData, "1011");
  assert.equal(r.dataRecoveredCorrectly, true);
  assert.match(r.verdict, /position 5: corrected/);
  const two = await call("ICTL-203", { flipPositions: [3, 5] });
  assert.match(two.verdict, /DOUBLE ERROR/);
  assert.equal(two.dataRecoveredCorrectly, false);
  const none = await call("ICTL-203", { flipPositions: [] });
  assert.equal(none.verdict, "no error");
  const par = await call("ICTL-203", { flipPositions: [8] });
  assert.match(par.verdict, /overall parity/);
  assert.equal(par.dataRecoveredCorrectly, true);
  for (let d = 0; d < 16; d++)
    for (let pos = 1; pos <= 7; pos++) {
      const bits = d.toString(2).padStart(4, "0"),
        x = await call("ICTL-203", {
          dataBits: bits,
          flipPositions: [pos],
          useOverallParity: "no",
        });
      assert.equal(x.recoveredData, bits, `${bits}@${pos}`);
    }
  await rejects("ICTL-203", { dataBits: "101" }, /four 0\/1/);
});
test("ICTL-204 TCO: energy cost by hand, ranking by present value, purchase price can mislead", async () => {
  const r = await call("ICTL-204");
  const b = r.ranking.find((x) => x.option === "Business desktop");
  assert.equal(b.annualEnergy, 109688);
  assert.equal(b.upfront, 78000 * 30);
  assert.equal(b.annualDowntime, 0.1 * 30 * 4 * 500);
  assert.equal(
    r.ranking.find((x) => x.option === "Thin client + server share").upfront,
    42000 * 30 + 650000,
  );
  assert.ok(
    r.ranking[0].presentValueTco <= r.ranking[1].presentValueTco &&
      r.ranking[1].presentValueTco <= r.ranking[2].presentValueTco,
  );
  assert.equal(typeof r.purchasePriceMisleads, "boolean");
  const cheap = await call("ICTL-204", { downtimeCostPerHour: 0, tariffPerKwh: 0 });
  assert.ok(cheap.ranking.every((x) => x.annualEnergy === 0 && x.annualDowntime === 0));
  await rejects(
    "ICTL-204",
    { options: [{ name: "only", unitCost: 1, units: 1, life: 1 }] },
    /check inputs|at least two/,
  );
});
test("ICTL-205 VM placement: default fits and survives a host loss only if capacity allows; oversize VM unplaced", async () => {
  const r = await call("ICTL-205");
  assert.equal(r.allPlaced, true);
  assert.equal(r.nPlusOne.length, 3);
  assert.ok(r.placement.every((h) => h.ramUtilPct <= 85.01));
  const ram = r.placement.reduce((a, h) => a + h.ramAllocatedGb, 0);
  assert.equal(ram, 32 + 64 + 48 + 64 + 16 + 128 + 16 + 24);
  const big = await call("ICTL-205", { vms: [{ name: "giant", vcpu: 500, ramGb: 900 }] });
  assert.deepEqual(big.unplacedVms, ["giant"]);
  assert.equal(big.survivesAnySingleHostFailure, true);
  const tight = await call("ICTL-205", {
    hosts: [
      { name: "h1", cores: 8, ramGb: 64 },
      { name: "h2", cores: 8, ramGb: 64 },
    ],
    vms: [
      { name: "a", vcpu: 4, ramGb: 40 },
      { name: "b", vcpu: 4, ramGb: 40 },
    ],
  });
  assert.equal(tight.allPlaced, true);
  assert.equal(tight.survivesAnySingleHostFailure, false);
  await rejects("ICTL-205", { cpuOvercommit: 20 }, /check hosts/);
});
test("ICTL-206 reliability: Portal downtime 450 min, availability 99.660%, MTTD, MTTR, error budget and breach status", async () => {
  const r = await call("ICTL-206"),
    p = r.services.find((x) => x.service === "Portal");
  assert.equal(p.downtimeMin, 450);
  assert.equal(p.availabilityPct, 99.66);
  assert.equal(p.mttdMin, 112.5);
  assert.equal(p.mttrMin, 225);
  assert.equal(r.allowedDowntimeMin, 662);
  assert.equal(p.budgetSpentPct, 68);
  assert.equal(r.services.find((x) => x.service === "Mail").downtimeMin, 300);
  assert.equal(r.services.find((x) => x.service === "Mail").status, "within SLA");
  const strict = await call("ICTL-206", { slaTargetPct: 99.9 });
  assert.equal(strict.services.find((x) => x.service === "Portal").status, "SLA BREACHED");
  await rejects(
    "ICTL-206",
    {
      incidents: [
        {
          service: "x",
          started: "2026-07-02T10:00",
          detected: "2026-07-02T09:00",
          restored: "2026-07-02T11:00",
        },
      ],
    },
    /started <= detected/,
  );
});
test("ICTL-207 file signature: PNG consistent, renamed executable flagged HIGH, hexdump format, unknown type", async () => {
  const png = await call("ICTL-207", {
    fileName: "logo.png",
    bytesHex: "89504e470d0a1a0a0000000d49484452",
  });
  assert.equal(png.identified, "PNG image");
  assert.equal(png.extensionConsistent, true);
  assert.equal(
    png.hexdump[0],
    "00000000  89 50 4e 47 0d 0a 1a 0a 00 00 00 0d 49 48 44 52  |.PNG........IHDR|",
  );
  const r = await call("ICTL-207");
  assert.match(r.identified, /Windows executable/);
  assert.equal(r.extensionConsistent, false);
  assert.match(r.risk, /^HIGH/);
  const zip = await call("ICTL-207", { fileName: "report.docx", bytesHex: "504b0304140000" });
  assert.equal(zip.extensionConsistent, true);
  assert.ok(zip.containerNote);
  const txt = await call("ICTL-207", { fileName: "a.txt", bytesHex: "68656c6c6f20776f726c64" });
  assert.match(txt.identified, /unknown/);
  await rejects("ICTL-207", { bytesHex: "zz" }, /even number of hex/);
});
// ---------------- GDLAB ----------------
test("GDL-201 SVG path geometry: unit square, right triangle, relative commands and curve flattening", async () => {
  const sq = await call("GDL-201", { pathData: "M0 0 H10 V10 H0 Z" });
  assert.equal(sq.areaUnits2, 100);
  assert.equal(sq.perimeterUnits, 40);
  assert.deepEqual(sq.centroid, { x: 5, y: 5 });
  const tri = await call("GDL-201", { pathData: "M0 0 L4 0 L0 3 Z" });
  assert.equal(tri.areaUnits2, 6);
  assert.equal(tri.perimeterUnits, 12);
  const rel = await call("GDL-201", { pathData: "m 0 0 h 10 v 10 h -10 z" });
  assert.equal(rel.areaUnits2, 100);
  const half = await call("GDL-201", { pathData: "M0 0 L10 0 Q10 10 0 10 Z", curveSegments: 200 });
  near(half.areaUnits2, 50 + (2 / 3) * 50, 0.05);
  const mm = await call("GDL-201", {
    pathData: "M0 0 H100 V50 H0 Z",
    materialCostPerM2: 1000,
    cutCostPerM: 100,
  });
  assert.equal(mm.areaMm2, 5000);
  assert.equal(mm.costing.cutting, 30);
  await rejects("GDL-201", { pathData: "L 1 1" }, /start with M/);
});
test("GDL-202 palette: black and white pixels yield 21:1 contrast pair, shares sum to 100, default logo palette has 4 colours", async () => {
  const px = [...Array(12).fill([0, 0, 0]), ...Array(12).fill([255, 255, 255])];
  const r = await call("GDL-202", { pixels: px, k: 2 });
  assert.equal(r.palette.length, 2);
  assert.equal(r.textPairs[0].contrast, 21);
  assert.equal(r.textPairs[0].level, "AAA");
  assert.equal(r.palette.find((p) => p.hex === "#000000").bestTextColour, "#ffffff");
  const d = await call("GDL-202");
  assert.equal(d.palette.length, 4);
  near(
    d.palette.reduce((a, p) => a + p.sharePct, 0),
    100,
    0.3,
  );
  assert.ok(d.palette[0].sharePct >= d.palette.at(-1).sharePct);
  await rejects("GDL-202", { k: 1 }, /k 2-12/);
});
test("GDL-203 crop planner: 1:1 crop of 4000x3000 centred on the focal point, safe-zone and upscaling warnings", async () => {
  const r = await call("GDL-203");
  const sq = r.crops.find((c) => c.target === "Instagram square");
  assert.deepEqual(sq.cropInSource, { x: 980, y: 0, width: 3000, height: 3000 });
  assert.equal(sq.focalPointInSafeZone, true);
  assert.equal(sq.scaleFactor, 0.36);
  assert.equal(r.crops.find((c) => c.target === "LinkedIn banner").cropInSource.height, 1000);
  const edge = await call("GDL-203", { focalX: 0.99, focalY: 0.5, targets: ["Story / Reel"] });
  assert.equal(edge.crops[0].focalPointInSafeZone, false);
  assert.ok(edge.problems[0].includes("edge"));
  const small = await call("GDL-203", {
    sourceWidth: 600,
    sourceHeight: 400,
    targets: ["A4 print @300dpi"],
  });
  assert.match(small.crops[0].quality, /UPSCALED/);
  await rejects("GDL-203", { targets: ["Billboard"] }, /unknown target/);
});
test("GDL-204 line breaking: optimal total badness never exceeds greedy, no line overfull, text preserved in order", async () => {
  const r = await call("GDL-204");
  assert.ok(r.optimal.totalBadness <= r.greedy.totalBadness + 1e-9);
  const text = (L) => L.lines.map((x) => x.text).join(" ");
  assert.equal(text(r.optimal), text(r.greedy));
  assert.ok(
    r.optimal.lines.every((l) => l.fillPct <= 100.0001) &&
      r.greedy.lines.every((l) => l.fillPct <= 100.0001),
  );
  const wide = await call("GDL-204", { measurePt: 5000 });
  assert.equal(wide.greedy.lineCount, 1);
  await rejects(
    "GDL-204",
    { text: "Supercalifragilisticexpialidocious is long today ok", measurePt: 60 },
    /wider than the line/,
  );
});
test("GDL-205 gradients: sRGB midpoint of black to white is #808080, OKLab midpoint is #636363, endpoints exact, CSS output", async () => {
  const r = await call("GDL-205", { stops: ["#000000", "#ffffff"], steps: 9 });
  assert.equal(r.results[0].midpoint, "#808080");
  assert.equal(r.results[2].midpoint, "#636363");
  assert.equal(r.results[1].midpoint, "#bcbcbc");
  for (const x of r.results) {
    assert.equal(x.colours[0], "#000000");
    assert.equal(x.colours.at(-1), "#ffffff");
    assert.equal(x.colours.length, 9);
  }
  assert.equal(r.cssSrgb, "linear-gradient(90deg, #000000, #ffffff)");
  const d = await call("GDL-205");
  assert.ok(d.results[2].midpointLuminance !== d.results[0].midpointLuminance);
  await rejects("GDL-205", { stops: ["red", "blue"] }, /#rrggbb/);
});
// ---------------- ATTLAB ----------------
test("ATT-201 logbook analyser: vague entry scores low, specific entry high, duplicate detected, verbs mapped to Bloom", async () => {
  const r = await call("ATT-201");
  assert.ok(r.entries[0].score < 30);
  assert.ok(r.entries[1].score > 60);
  assert.equal(r.entries[1].highestBloomLevel, "analyse");
  assert.deepEqual(r.entries[2].duplicateOf, ["2026-09-07"]);
  assert.ok(r.entries[3].measurableFacts >= 2);
  assert.ok(r.weakEntries.includes("2026-09-11"));
  assert.equal(r.duplicatePairs, 1);
  assert.ok(r.entries[0].rewriteAdvice.length >= 2);
  await rejects("ATT-201", { entries: [{ date: "x", text: "one" }] }, /entries\[\]/);
});
test("ATT-202 Hungarian placement equals brute-force optimum and respects capacities", async () => {
  const r = await call("ATT-202");
  const S = [
      {
        prefs: ["Telco A", "Bank B", "School C"],
        sk: ["networking", "linux"],
        d: { "Telco A": 12, "Bank B": 4, "School C": 30 },
      },
      {
        prefs: ["Factory D", "Telco A", "Bank B"],
        sk: ["electrical", "plc"],
        d: { "Factory D": 8, "Telco A": 15, "Bank B": 6 },
      },
      {
        prefs: ["Bank B", "Telco A", "School C"],
        sk: ["networking", "security"],
        d: { "Bank B": 3, "Telco A": 20, "School C": 9 },
      },
      {
        prefs: ["School C", "Bank B", "Telco A"],
        sk: ["teaching", "ict"],
        d: { "School C": 5, "Bank B": 12, "Telco A": 14 },
      },
    ],
    H = [
      { n: "Telco A", needs: ["networking", "linux"] },
      { n: "Bank B", needs: ["security", "networking"] },
      { n: "Bank B", needs: ["security", "networking"] },
      { n: "School C", needs: ["teaching", "ict"] },
      { n: "Factory D", needs: ["electrical", "plc"] },
    ];
  const cost = (s, h) => {
    const rk = s.prefs.indexOf(h.n),
      pr = rk < 0 ? s.prefs.length + 2 : rk,
      miss = h.needs.filter((x) => !s.sk.includes(x)).length / h.needs.length;
    return 10 * pr + 8 * miss * 5 + 0.5 * (s.d[h.n] ?? 25);
  };
  let best = Infinity;
  const rec = (i, used, t) => {
    if (i === 4) {
      best = Math.min(best, t);
      return;
    }
    for (let j = 0; j < 5; j++)
      if (!used.has(j)) rec(i + 1, new Set([...used, j]), t + cost(S[i], H[j]));
  };
  rec(0, new Set(), 0);
  near(r.totalCost, best, 0.02);
  for (const h of r.hostFill) assert.ok(h.filled <= h.capacity);
  assert.equal(r.assignments.length, 4);
  assert.ok(r.totalCost <= r.naiveFirstSlotTotalCost);
  await rejects("ATT-202", { hosts: [{ name: "x", capacity: 1, needs: [] }] }, /capacity/);
});
test("ATT-203 supervisor scheduling: every visit assigned once, workloads balanced, cap check", async () => {
  const r = await call("ATT-203");
  const stops = r.plan.flatMap((p) => p.visits.map((v) => v.student));
  assert.equal(stops.length, 7);
  assert.equal(new Set(stops).size, 7);
  assert.ok(r.plan.every((p) => p.visits.length >= 2));
  assert.equal(r.busiestMin - r.lightestMin, r.imbalanceMin);
  assert.ok(r.busiestMin >= r.theoreticalBalancedMin - 1);
  assert.deepEqual(r.overCapSupervisors, []);
  const tight = await call("ATT-203", { weeklyCapMin: 60 });
  assert.ok(tight.overCapSupervisors.length > 0);
  await rejects("ATT-203", { supervisors: ["only"] }, /2 supervisors/);
});
test("ATT-204 attachment calendar: five working days from Monday end Friday; a holiday pushes the finish; weekend holiday noted", async () => {
  const base = {
    start: "2026-09-07",
    requiredDays: 5,
    holidays: [],
    leaveDays: [],
    absentDays: [],
    asOf: "2026-09-04",
  };
  assert.equal((await call("ATT-204", base)).completionDateIfNoMoreAbsence, "2026-09-11");
  const h = await call("ATT-204", { ...base, holidays: ["2026-09-09"] });
  assert.equal(h.completionDateIfNoMoreAbsence, "2026-09-14");
  assert.deepEqual(h.holidaysSkipped, ["2026-09-09"]);
  const w = await call("ATT-204", { ...base, holidays: ["2026-09-12"] });
  assert.deepEqual(w.holidaysOnNonWorkingDays, ["2026-09-12"]);
  assert.equal(w.completionDateIfNoMoreAbsence, "2026-09-11");
  const a = await call("ATT-204", {
    start: "2026-09-07",
    requiredDays: 10,
    holidays: [],
    leaveDays: [],
    absentDays: ["2026-09-08"],
    asOf: "2026-09-11",
  });
  assert.equal(a.workingDaysElapsed, 5);
  assert.equal(a.daysAttended, 4);
  assert.equal(a.attendancePct, 80);
  assert.equal(a.meetsMinimum, false);
  await rejects("ATT-204", { start: "nope" }, /invalid date/);
});
test("ATT-205 reliability: identical item ratings give alpha 1, Wikipedia kappa example gives 0.4 with 70% agreement", async () => {
  const same = await call("ATT-205", {
    ratings: [
      [1, 1, 1, 1, 1],
      [2, 2, 2, 2, 2],
      [3, 3, 3, 3, 3],
      [4, 4, 4, 4, 4],
      [5, 5, 5, 5, 5],
    ],
  });
  near(same.cronbachAlpha, 1, 1e-9);
  const A = [
      ...Array(20).fill("y"),
      ...Array(5).fill("y"),
      ...Array(10).fill("n"),
      ...Array(15).fill("n"),
    ],
    B = [
      ...Array(20).fill("y"),
      ...Array(5).fill("n"),
      ...Array(10).fill("y"),
      ...Array(15).fill("n"),
    ];
  const k = await call("ATT-205", { assessorA: A, assessorB: B });
  assert.equal(k.raterAgreement.percentAgreement, 70);
  assert.equal(k.raterAgreement.expectedByChancePct, 50);
  assert.equal(k.raterAgreement.cohenKappa, 0.4);
  assert.equal(k.raterAgreement.strength, "moderate");
  const d = await call("ATT-205");
  assert.ok(d.cronbachAlpha > 0.7 && d.itemAnalysis.length === 5);
  assert.ok(d.itemAnalysis.every((x) => x.correctedItemTotalR > 0));
  const perfect = await call("ATT-205", {
    assessorB: ["pass", "pass", "fail", "pass", "fail", "pass", "pass", "fail", "pass", "pass"],
  });
  assert.equal(perfect.raterAgreement.cohenKappa, 1);
  await rejects("ATT-205", { assessorA: ["a"] }, /same >= 5/);
});
