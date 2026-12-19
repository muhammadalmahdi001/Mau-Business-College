import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/a43-cnt-rules.js";

test("CNT009 sanitiser removes scripts, handlers and unsafe links but keeps formatting", () => {
  const r = R.sanitizeHtml(
    '<p onclick="x()">Hi <strong>there</strong></p><script>alert(1)</script><a href="javascript:alert(1)">bad</a><a href="https://ok.org">ok</a><iframe src="x"></iframe>',
  );
  assert.ok(!/script|onclick|javascript:|iframe/i.test(r.html));
  assert.match(r.html, /<strong>there<\/strong>/);
  assert.match(r.html, /rel="noopener noreferrer"/);
  assert.ok(r.removed.length >= 3);
});
test("CNT009 markdown converts headings, lists, emphasis and tables", () => {
  const h = R.markdownToHtml(
    "# Title\n\nSome **bold** and *em*.\n\n- a\n- b\n\n| A | B |\n|---|--:|\n| 1 | 2 |",
  );
  assert.match(h, /<h1>Title<\/h1>/);
  assert.match(h, /<strong>bold<\/strong>/);
  assert.match(h, /<ul>[\s\S]*<li>a<\/li>/);
  assert.match(h, /<th scope="col">A<\/th>/);
  assert.match(h, /text-align:right/);
  assert.match(R.sanitizeHtml(h).html, /text-align:right/);
  assert.ok(!/style=/.test(R.sanitizeHtml('<td style="position:fixed">x</td>').html));
});
test("CNT011 table validation flags ragged rows and missing caption", () => {
  const t = R.parseTable("| A | B |\n|---|---|\n| 1 |\n| 2 | 3 |");
  const v = R.validateTable(t);
  assert.equal(v.ok, false);
  assert.ok(v.problems.some((p) => /Row 1/.test(p)));
  assert.ok(v.problems.some((p) => /caption/i.test(p)));
});
test("CNT019 LaTeX converts fractions, powers and roots; reports unknown commands", () => {
  const a = R.latexToMathML("\\frac{a+b}{2}+x^2+\\sqrt{y}");
  assert.deepEqual(a.errors, []);
  assert.match(a.mathml, /<mfrac>/);
  assert.match(a.mathml, /<msup><mi>x<\/mi><mrow><mn>2<\/mn><\/mrow><\/msup>/);
  assert.match(a.mathml, /<msqrt>/);
  const b = R.latexToMathML("\\bogus{x}");
  assert.ok(b.errors.length);
  const c = R.renderMathInText("Area is $\\pi r^2$ ok");
  assert.equal(c.formulas, 1);
  assert.match(c.html, /<mi>π<\/mi>/);
});
test("CNT032 diff reports added and removed lines", () => {
  const d = R.lineDiff("a\nb\nc", "a\nB\nc\nd");
  const s = R.diffStats(d);
  assert.equal(s.added, 2);
  assert.equal(s.removed, 1);
  assert.equal(s.unchanged, 2);
});
test("CNT034 three-way merge combines separate edits and marks overlapping ones", () => {
  const base = "one\ntwo\nthree\nfour";
  const clean = R.threeWayMerge(base, "ONE\ntwo\nthree\nfour", "one\ntwo\nthree\nFOUR");
  assert.equal(clean.clean, true);
  assert.equal(clean.text, "ONE\ntwo\nthree\nFOUR");
  const bad = R.threeWayMerge(base, "one\nTWO\nthree\nfour", "one\n2\nthree\nfour");
  assert.equal(bad.clean, false);
  assert.equal(bad.conflicts, 1);
  assert.match(bad.text, /<<<<<<< mine/);
  assert.equal(R.threeWayMerge(base, base, "x").text, "x");
});
test("CNT015/016/018 embeds map provider links to safe frames and refuse unknown hosts", () => {
  assert.equal(
    R.embedFor("document", "https://docs.google.com/document/d/ABC123/edit").embedUrl,
    "https://docs.google.com/document/d/ABC123/preview",
  );
  assert.equal(
    R.embedFor("presentation", "https://docs.google.com/presentation/d/XYZ/edit").provider,
    "google-slides",
  );
  assert.match(
    R.embedFor("interactive", "https://youtu.be/abc123").embedUrl,
    /youtube-nocookie\.com\/embed\/abc123/,
  );
  assert.throws(() => R.embedFor("document", "http://docs.google.com/document/d/A/edit"), /https/);
  assert.throws(() => R.embedFor("interactive", "https://evil.example/x"), /H5P/);
  assert.match(
    R.iframeHtml(R.embedFor("document", "https://x.org/a.pdf"), 'A "doc"'),
    /title="A &quot;doc&quot;".*sandbox=/,
  );
});
test("CNT025 time estimate adds reading, video and extras and lets a trainer figure win", () => {
  const text = "word ".repeat(600);
  const e = R.estimateMinutes({ text, videoSeconds: 300, selfChecks: 2 });
  assert.equal(e.calculated, 3 + 5 + 2);
  assert.equal(R.estimateMinutes({ text, explicit: 20 }).minutes, 20);
});
test("CNT023/037/038/039 availability explains each reason", () => {
  const now = new Date("2026-11-09T00:00:00Z");
  const base = {
    visibility: "all",
    visibleGroups: [],
    releaseAt: null,
    releaseAfterDays: null,
    expiresAt: null,
    expiryAction: "hide",
    archived: false,
    prerequisites: [],
  };
  const l = {
    role: "STUDENT",
    groups: ["g1"],
    completedLessonIds: [],
    releaseAnchorCompletedAt: null,
    enrolledAt: new Date("2026-11-01T00:00:00Z"),
  };
  assert.equal(R.lessonAvailability(base, l, now).available, true);
  assert.equal(
    R.lessonAvailability({ ...base, prerequisites: ["p"] }, l, now).code,
    "prerequisite",
  );
  assert.equal(
    R.lessonAvailability({ ...base, visibility: "groups", visibleGroups: ["g2"] }, l, now).code,
    "visibility",
  );
  assert.equal(
    R.lessonAvailability({ ...base, visibility: "groups", visibleGroups: ["g1"] }, l, now)
      .available,
    true,
  );
  assert.equal(
    R.lessonAvailability({ ...base, releaseAt: new Date("2026-12-01") }, l, now).code,
    "release",
  );
  assert.equal(R.lessonAvailability({ ...base, releaseAfterDays: 14 }, l, now).available, false);
  assert.equal(R.lessonAvailability({ ...base, releaseAfterDays: 3 }, l, now).available, true);
  assert.equal(
    R.lessonAvailability({ ...base, expiresAt: new Date("2026-11-01") }, l, now).code,
    "expired",
  );
  assert.equal(
    R.lessonAvailability(
      { ...base, expiresAt: new Date("2026-11-01"), expiryAction: "readonly" },
      l,
      now,
    ).available,
    true,
  );
  assert.equal(
    R.lessonAvailability({ ...base, archived: true }, { ...l, role: "TRAINER" }, now).available,
    true,
  );
});
test("CNT023 prerequisite cycles are found", () => {
  assert.deepEqual(R.prerequisiteCycle({ a: ["b"], b: ["c"] }, "c", ["a"])?.length, 4);
  assert.equal(R.prerequisiteCycle({ a: ["b"] }, "c", ["a"]), null);
});
test("CNT046 accessibility audit finds missing alt text, skipped headings, bare tables and vague links", () => {
  const r = R.auditLessonHtml(
    '<h1>A</h1><h3>B</h3><img src="x"><img src="y" alt="image"><table><tr><td>1</td></tr></table><a href="u">click here</a><iframe src="z"></iframe>',
  );
  const rules = r.findings.map((f) => f.rule);
  for (const x of [
    "heading-skip",
    "img-alt",
    "img-alt-meaningless",
    "table-header",
    "link-text",
    "iframe-title",
  ])
    assert.ok(rules.includes(x), x);
  assert.ok(r.score < 60);
  assert.equal(
    R.auditLessonHtml(
      '<h1>A</h1><img src="x" alt="Chart of sales"><table><caption>c</caption><tr><th>h</th></tr></table>',
    ).score,
    100,
  );
});
test("CNT048 checklist: accuracy and alignment are must-pass", () => {
  const all = Object.fromEntries(R.QUALITY_ITEMS.map((i) => [i.key, true]));
  assert.equal(R.scoreChecklist(all).verdict, "pass");
  assert.equal(R.scoreChecklist({ ...all, accuracy: false }).verdict, "fail");
  assert.equal(R.scoreChecklist({ objectives: true }).verdict, "incomplete");
});
test("CNT043/044 licence checks and attribution lines", () => {
  assert.equal(R.licenceCheck("CC-BY-ND-4.0", { modify: true }).allowed, false);
  assert.equal(R.licenceCheck("CC-BY-4.0", { modify: true, commercial: true }).allowed, true);
  assert.equal(R.licenceCheck(null, {}).known, false);
  assert.equal(R.licenceCheck("LICENSED-INTERNAL", { reuseInOtherCourse: true }).allowed, false);
  assert.match(
    R.attributionLine({
      title: "Ledger basics",
      author: "J. Doe",
      licence: "CC-BY-4.0",
      changed: true,
    }),
    /“Ledger basics” by J\. Doe is licensed under CC BY 4\.0.*Changes were made\./,
  );
});
test("CNT045 citations format in APA, Harvard and IEEE and flag problems", () => {
  const c = {
    kind: "book",
    authors: ["Jane Mwangi", "Peter Otieno"],
    title: "Cost Accounting",
    year: 2021,
    publisher: "Longhorn",
  };
  assert.match(
    R.formatCitation(c, "apa"),
    /^Mwangi, J\. & Otieno, P\. \(2021\)\. Cost Accounting\. Longhorn/,
  );
  assert.match(R.formatCitation(c, "harvard"), /Mwangi, J\. and Otieno, P\. \(2021\)/);
  assert.match(R.formatCitation(c, "ieee", 3), /^\[3\] J\. Mwangi, P\. Otieno, "Cost Accounting,"/);
  assert.ok(R.citationProblems({ kind: "web", authors: [], title: "x" }).length >= 2);
});
test("CNT056 glossary links the first mention only and skips anchors", () => {
  const r = R.linkGlossary("<p>A ledger records. The ledger again. <a href='x'>ledger</a></p>", [
    { term: "ledger", definition: "Book of accounts" },
  ]);
  assert.equal(r.linked, 1);
  assert.equal((r.html.match(/<dfn/g) ?? []).length, 1);
});
test("CNT057 summary picks key sentences and respects the limit", () => {
  const t =
    "Accounting records money. Money moves through ledgers and journals every day. Cats are nice. Ledgers and journals form the books of account. The weather is dry.";
  const s = R.summarise(t, 2);
  assert.ok(s.split(/(?<=\.)\s/).length <= 2);
  assert.match(s, /ledgers/i);
});
test("CNT054/055 activities validate and grade; self-checks grade by kind", () => {
  assert.ok(R.validateActivity({ kind: "match", pairs: [{ left: "a", right: "1" }] }).length);
  const a = {
    kind: "match" as const,
    pairs: [
      { left: "a", right: "1" },
      { left: "b", right: "2" },
    ],
  };
  assert.deepEqual(R.gradeActivity(a, { matches: { a: "1", b: "x" } }), {
    score: 1,
    max: 2,
    detail: ["b is not matched correctly."],
  });
  assert.equal(
    R.gradeActivity({ kind: "order", items: ["x", "y", "z"] }, { order: ["x", "z", "y"] }).score,
    1,
  );
  assert.equal(
    R.gradeActivity(
      { kind: "hotspot", spots: [{ id: "s", x: 50, y: 50, r: 5, label: "L" }] },
      { clicks: [{ x: 52, y: 51 }] },
    ).score,
    1,
  );
  assert.equal(
    R.gradeSelfCheck({ kind: "single", options: ["a", "b"], answer: 1 }, 1).correct,
    true,
  );
  assert.equal(R.gradeSelfCheck({ kind: "multi", options: [], answer: [0, 2] }, [0]).partial, 0.5);
  assert.equal(
    R.gradeSelfCheck({ kind: "short", options: [], answer: ["Debit", "dr"] }, "  debit ").correct,
    true,
  );
  assert.ok(R.selfCheckProblems({ kind: "single", prompt: "q", options: ["a"], answer: 0 }).length);
});
test("CNT050/051 export and print produce clean documents", () => {
  const l = {
    id: "1",
    title: "T",
    body: "<p>x</p>",
    html: "<p>x <a href='https://a.org'>l</a></p><script>bad()</script>",
    objectives: ["Explain x"],
    summary: "S",
    glossary: [{ term: "t", definition: "d" }],
    citations: ["C1"],
    further: [{ title: "F", url: "https://f.org" }],
    licence: "CC-BY-4.0",
    attribution: "credit",
    minutes: 5,
  };
  assert.match(
    R.exportLesson(l, "markdown").body,
    /## Objectives[\s\S]*## Key terms[\s\S]*## References/,
  );
  assert.equal(JSON.parse(R.exportLesson(l, "json").body).schema, "measur.lesson.v1");
  assert.ok(!/script/.test(R.exportLesson(l, "html").body));
  assert.match(R.exportLesson(l, "text").body, /^T\n=/);
});
test("CNT052/053 translation checks and localised formats", () => {
  assert.ok(
    R.translationProblems("<p>Pay 100 now</p>", "<p>Lipa 200 sasa</p>").some((p) =>
      /Numbers/.test(p),
    ),
  );
  assert.ok(R.translationProblems("<p>a</p>", "<p>a</p><p>b</p>").some((p) => /structure/.test(p)));
  assert.deepEqual(R.translationProblems("<p>Pay 100</p>", "<p>Lipa 100</p>"), []);
  assert.match(
    R.localise("{currency:KES:1500} on {date:2026-11-09} {percent:12}", "en-KE"),
    /Ksh\s?1,500\.00 on 9 November 2026 12%/,
  );
  assert.equal(R.translationStatus("b", { sourceHash: "a", status: "published" }), "outdated");
});
test("CNT059 objectives are matched to unit outcomes and checked for measurable verbs", () => {
  const r = R.objectivesCoverage(
    ["Prepare a trial balance", "Explain depreciation"],
    ["Prepare a trial balance", "Understand things"],
    [],
  );
  assert.deepEqual(r.matched, ["Prepare a trial balance"]);
  assert.deepEqual(r.notMeasurable, ["Understand things"]);
  assert.deepEqual(r.unmatched, ["Explain depreciation"]);
});
test("CNT060 change digest sizes the change", () => {
  assert.equal(R.changeDigest("<p>a</p>", "<p>a</p>").level, "none");
  assert.equal(R.changeDigest("one two", "one three").level, "minor");
});
