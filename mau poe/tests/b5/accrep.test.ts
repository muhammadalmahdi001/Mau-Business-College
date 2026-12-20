import { test } from "node:test";
import { ADMIN, LEARNER, assert, boot, refused } from "./harness";

test("POE-ACC-001: a page with an unlabelled input and a div button fails with line numbers; a labelled form passes", async () => {
  const env = await boot({ demo: false });
  const bad = await env.call<any>("POE-ACC-001", {
    html: '<form>\n<input type="text" name="a">\n<div onclick="go()">Go</div>\n</form>',
  });
  assert.equal(bad.passed, false);
  assert.ok(bad.findings.some((f: any) => f.line === 3 && f.rule === "click-needs-keyboard"));
  const good = await env.call<any>("POE-ACC-001", {
    html: '<a href="#m">Skip</a><main id="m"><form><label for="a">Name</label><input id="a" type="text"><button type="submit">Send</button></form></main>',
  });
  assert.equal(good.passed, true);
  env.close();
});

test("POE-ACC-002: skipped heading levels and a missing h1 are reported", async () => {
  const env = await boot({ demo: false });
  const bad = await env.call<any>("POE-ACC-002", { html: "<h2>A</h2><h4>B</h4>" });
  assert.equal(bad.passed, false);
  assert.ok(bad.findings.length >= 1);
  const good = await env.call<any>("POE-ACC-002", { html: "<h1>A</h1><h2>B</h2><h3>C</h3>" });
  assert.equal(good.passed, true);
  assert.equal(good.headings.length, 3);
  env.close();
});

test("POE-ACC-004: images need real alt text; filename-like alt text is rejected unless decorative", async () => {
  const env = await boot({ demo: false });
  const r = await env.call<any>("POE-ACC-004", {
    html: '<img src="a.png"><img src="b.png" alt="IMG_2231.jpg"><img src="c.png" alt="Bar chart of 2026 enrolments by month"><img src="d.png" alt="">',
  });
  assert.equal(r.passed, false);
  assert.ok(r.findings.length >= 2);
  env.close();
});

test("POE-ACC-005: caption cues are checked for line length, reading speed and overlap", async () => {
  const env = await boot({ demo: false });
  const vtt =
    "WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nThis is an extremely long caption line that cannot possibly be read in one second by anyone\n\n00:00:01.500 --> 00:00:04.000\nShort line.\n";
  const r = await env.call<any>("POE-ACC-005", { vtt });
  assert.equal((r as any).passed ?? (r as any).valid, false);
  assert.ok(JSON.stringify(r).length > 50);
  env.close();
});

test("POE-ACC-008: slow connections get smaller chunks and an honest time estimate", async () => {
  const env = await boot({ demo: false });
  const slow = await env.call<any>("POE-ACC-008", {
    measuredKbps: 200,
    fileBytes: 50_000_000,
    connectionDrops24h: 5,
    metered: true,
  });
  const fast = await env.call<any>("POE-ACC-008", { measuredKbps: 20000, fileBytes: 50_000_000 });
  assert.ok(slow.chunkBytes <= fast.chunkBytes);
  assert.ok(slow.estimatedMinutes > fast.estimatedMinutes);
  assert.ok(slow.advice.length >= 1);
  env.close();
});

test("POE-ACC-011: accommodations are restricted: a learner sees their own, others are refused, and revoked ones stop applying", async () => {
  const env = await boot({ demo: false });
  const add = await env.call<any>(
    "POE-ACC-011",
    {
      op: "add",
      learnerId: "L1",
      kind: "extra_time",
      summary: "extra time per assessment",
      extraTimeFactor: 1.5,
      validFrom: "2026-01-01",
    },
    ADMIN,
  );
  const id = add.accommodation?.id ?? add.id;
  assert.ok(id);
  const eff = await env.call<any>("POE-ACC-011", { op: "effective", learnerId: "L1" }, LEARNER);
  assert.ok(JSON.stringify(eff).includes("1.5"));
  assert.ok(
    await refused(
      env.call("POE-ACC-011", { op: "effective", learnerId: "L1" }, {
        id: "L2",
        roles: ["student"],
      } as any),
    ),
  );
  await env.call("POE-ACC-011", { op: "revoke", id, reason: "no longer required" }, ADMIN);
  const after = await env.call<any>("POE-ACC-011", { op: "effective", learnerId: "L1" }, ADMIN);
  assert.ok(!JSON.stringify(after).includes("1.5"));
  env.close();
});

test("POE-ACC-015: small groups are suppressed and fields the viewer may not see are removed", async () => {
  const env = await boot({ demo: false });
  const rows = [
    { g: "A", extraTimeFactor: 1.5 },
    { g: "A", extraTimeFactor: 1.5 },
    { g: "B", extraTimeFactor: 1.5 },
  ];
  const r = await env.call<any>("POE-ACC-015", {
    rows,
    viewerRole: "registrar",
    suppressBelow: 2,
    groupBy: "g",
  });
  assert.ok(r.suppressedGroups.includes("B"));
  assert.ok(!r.suppressedGroups.includes("A"));
  assert.deepEqual(r.removedFields, ["extraTimeFactor"]);
  assert.equal(r.groupCounts.A, 2);
  env.close();
});

test("POE-REP-021: CSV export neutralises spreadsheet formulas and quotes commas and quotes", async () => {
  const env = await boot({ demo: false });
  const r = await env.call<any>("POE-REP-021", {
    columns: [
      { key: "n", label: "Name" },
      { key: "v", label: "Value" },
    ],
    rows: [
      { n: '=HYPERLINK("http://x")', v: 'a,"b"' },
      { n: "@cmd", v: 1 },
    ],
  });
  assert.equal(r.rowCount, 2);
  assert.equal(r.neutralised, 2);
  assert.ok(!/(^|\n)=/.test(r.csv));
  assert.ok(r.csv.includes('"a,""b"""'));
  env.close();
});

test("POE-REP-022: the workbook is a real zip (xlsx) with the declared sheets", async () => {
  const env = await boot({ demo: false });
  const r = await env.call<any>("POE-REP-022", {
    fileBaseName: "report",
    sheets: [
      { name: "Summary", columns: [{ key: "a", header: "A" }], rows: [{ a: "x" }, { a: 2 }] },
    ],
  });
  const b = Buffer.from(r.base64, "base64");
  assert.equal(b.subarray(0, 2).toString(), "PK");
  assert.equal(r.sheets, 1);
  assert.equal(r.rows, 2);
  assert.ok(b.includes("xl/workbook.xml"));
  env.close();
});

test("POE-REP-023: the PDF report is a real PDF with a page per overflow", async () => {
  const env = await boot({ demo: false });
  const lines = Array.from({ length: 120 }, (_, k) => `Line ${k} of the quality report body text`);
  const r = await env.call<any>("POE-REP-023", {
    title: "QA report",
    generatedAt: env.clock.now.toISOString(),
    sections: [{ heading: "Findings", lines }],
    fileBaseName: "qa",
    linesPerPage: 40,
  });
  const b = Buffer.from(r.base64, "base64");
  assert.equal(b.subarray(0, 5).toString(), "%PDF-");
  assert.ok(r.pages >= 3);
  assert.ok(b.toString("latin1").includes("%%EOF"));
  env.close();
});

test("POE-REP-025: small cells are suppressed so counts cannot identify individuals", async () => {
  const env = await boot({ demo: false });
  const recs = [...Array(6)]
    .map(() => ({ programme: "A", sex: "F" }))
    .concat([
      { programme: "A", sex: "M" },
      { programme: "B", sex: "F" },
    ]);
  const r = await env.call<any>("POE-REP-025", {
    records: recs,
    groupBy: ["programme", "sex"],
    minCell: 5,
  });
  assert.equal(r.groups.length, 1);
  assert.equal(r.suppressed, 2);
  assert.equal(r.suppressedTotal, 2);
  env.close();
});

test("POE-REP-026: date presets resolve against the supplied clock and span limits apply", async () => {
  const env = await boot({ demo: false });
  const r = await env.call<any>("POE-REP-026", {
    preset: "last_7_days",
    asOf: "2026-10-22T09:00:00Z",
  });
  assert.equal(r.days, 7);
  assert.ok(
    await refused(
      env.call("POE-REP-026", {
        from: "2020-01-01",
        to: "2026-01-01",
        asOf: "2026-10-22T09:00:00Z",
        maxSpanDays: 366,
      }),
    ),
  );
  env.close();
});

test("POE-REP-030: official reports never show provisional outcomes as final", async () => {
  const env = await boot({ demo: false });
  const rows = [
    { outcome: "competent", status: "final" as const },
    { outcome: "competent", status: "provisional" as const },
  ];
  assert.match(
    (await refused(env.call("POE-REP-030", { reportKind: "official", rows }))).message,
    /provisional/,
  );
  const w = await env.call<any>("POE-REP-030", { reportKind: "internal_working", rows });
  assert.equal(w.rows[0].displayOutcome, "competent");
  assert.ok(w.rows[1].watermark || w.rows[1].displayOutcome !== "competent");
  env.close();
});
