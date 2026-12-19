import test from "node:test";
import assert from "node:assert/strict";
import * as C from "../src/lib/a38-cmp-rules.ts";
import * as L from "../src/lib/a38-lib-rules.ts";
const now = new Date("2027-03-10T12:00:00Z"),
  DAY = 86_400_000;
test("CMP002/004/011 outcome mapping and gaps", () => {
  assert.equal(
    C.outcomeProblem("PLO-1", "Graduates can prepare accurate financial statements", "apply"),
    null,
  );
  assert.match(
    C.outcomeProblem("plo1", "Graduates can prepare accurate statements", "apply")!,
    /codes/,
  );
  assert.match(C.outcomeProblem("PLO-1", "short", "apply")!, /outcome/);
  assert.match(
    C.outcomeProblem("PLO-1", "Graduates can prepare accurate statements", "magic")!,
    /Level/,
  );
  const cov = C.outcomeCoverage(
    [
      { id: "o1", code: "PLO-1" },
      { id: "o2", code: "PLO-2" },
    ],
    [
      { outcomeId: "o1", unitId: "u1", weight: 2 },
      { outcomeId: "o1", unitId: "u2", weight: 1 },
    ],
  );
  assert.deepEqual(
    cov.map((c) => [c.code, c.units, c.weight, c.covered]),
    [
      ["PLO-1", 2, 3, true],
      ["PLO-2", 0, 0, false],
    ],
  );
  const g = C.lessonGaps(
    ["a", "b", "c", "d"],
    [
      { learningOutcomeId: "a", coverage: "introduces" },
      { learningOutcomeId: "a", coverage: "assesses" },
      { learningOutcomeId: "b", coverage: "introduces" },
      { learningOutcomeId: "c", coverage: "assesses" },
    ],
  );
  assert.equal(g[0].gap, null);
  assert.equal(g[1].gap, "taught but never assessed");
  assert.equal(g[2].gap, "assessed but never taught");
  assert.equal(g[3].gap, "not taught");
  assert.equal(C.coverageProblem("assesses"), null);
  assert.match(C.coverageProblem("x")!, /Coverage/);
  assert.equal(C.activityProblem("lesson"), null);
  assert.match(C.activityProblem("lab")!, /Activity type/);
});
test("CMP013 prerequisites", () => {
  assert.equal(C.meetsLevel("advanced", "competent"), true);
  assert.equal(C.meetsLevel("developing", "competent"), false);
  assert.equal(C.meetsLevel(undefined, "developing"), false);
  assert.deepEqual(
    C.unmetPrerequisites(
      [
        { requiresId: "a", minLevel: "competent" },
        { requiresId: "b", minLevel: "developing" },
      ],
      { a: "developing", b: "developing" },
    ),
    [{ requiresId: "a", minLevel: "competent" }],
  );
  assert.deepEqual(
    C.unmetPrerequisites([{ requiresId: "a", minLevel: "competent" }], { a: "advanced" }),
    [],
  );
  const edges = [
    { from: "a", to: "b" },
    { from: "b", to: "c" },
  ];
  assert.equal(C.prereqCycle(edges, "c", "a"), true);
  assert.equal(C.prereqCycle(edges, "a", "c"), false);
});
test("CMP018 reassessment rules", () => {
  const base = {
    currentLevel: "developing",
    attempts: 0,
    maxAttempts: 3,
    lastDoneAt: null,
    reason: "I will redo the practical twice",
    now,
    openRequest: false,
  };
  assert.equal(C.reassessProblem(base), null);
  assert.match(C.reassessProblem({ ...base, openRequest: true })!, /already open/);
  assert.match(C.reassessProblem({ ...base, currentLevel: "competent" })!, /already reached/);
  assert.match(C.reassessProblem({ ...base, attempts: 3 })!, /used up/);
  assert.match(
    C.reassessProblem({ ...base, lastDoneAt: new Date(now.getTime() - 2 * DAY) })!,
    /Wait 7 days/,
  );
  assert.equal(C.reassessProblem({ ...base, lastDoneAt: new Date(now.getTime() - 8 * DAY) }), null);
  assert.match(C.reassessProblem({ ...base, reason: "x" })!, /prepare/);
  assert.equal(C.reassessProblem({ ...base, currentLevel: null }), null);
});
test("CMP027 document checks", () => {
  assert.equal(C.docProblem("unit", "syllabus", "Unit syllabus", "application/pdf", 1000), null);
  assert.match(C.docProblem("class", "syllabus", "T1", "application/pdf", 1000)!, /Attach to/);
  assert.match(C.docProblem("unit", "memes", "Title", "application/pdf", 1000)!, /Kind/);
  assert.match(C.docProblem("unit", "syllabus", "Title", "image/png", 1000)!, /PDF/);
  assert.match(
    C.docProblem("unit", "syllabus", "Title", "application/pdf", 30 * 1048576)!,
    /25 MB/,
  );
  assert.match(C.docProblem("unit", "syllabus", "T", "application/pdf", 10)!, /title/);
});
test("CMP029 moderation", () => {
  const o = {
    assessorId: "a",
    moderatorId: "m",
    proposed: "competent",
    final: "competent",
    note: "",
  };
  assert.equal(C.moderationProblem(o), null);
  assert.match(C.moderationProblem({ ...o, moderatorId: "a" })!, /other than the assessor/);
  assert.match(C.moderationProblem({ ...o, final: "developing" })!, /explain why/);
  assert.equal(
    C.moderationProblem({
      ...o,
      final: "developing",
      note: "Evidence did not show safe handling of the equipment.",
    }),
    null,
  );
  assert.match(
    C.moderationProblem({
      ...o,
      proposed: "advanced",
      final: "developing",
      note: "Evidence was not enough.",
    })!,
    /fuller/,
  );
  assert.match(C.moderationProblem({ ...o, final: "expert" })!, /Level/);
  assert.equal(C.sampleSize(100), 20);
  assert.equal(C.sampleSize(10), 3);
  assert.equal(C.sampleSize(2), 2);
  assert.equal(C.sampleSize(0), 0);
});
test("CMP031 grading scales", () => {
  assert.equal(C.scaleProblem(C.DEFAULT_SCALE), null);
  assert.equal(C.scoreToLevel(C.DEFAULT_SCALE, 49), "developing");
  assert.equal(C.scoreToLevel(C.DEFAULT_SCALE, 50), "competent");
  assert.equal(C.scoreToLevel(C.DEFAULT_SCALE, 80), "advanced");
  assert.equal(C.scoreToLevel(C.DEFAULT_SCALE, 100), "advanced");
  assert.equal(
    C.scoreToLevel(
      [
        { key: "developing", label: "NYC", minScore: 0 },
        { key: "competent", label: "C", minScore: 60 },
      ],
      90,
    ),
    "competent",
  );
  assert.match(
    C.scaleProblem([
      { key: "developing", label: "x1", minScore: 10 },
      { key: "competent", label: "c1", minScore: 50 },
    ])!,
    /start at 0/,
  );
  assert.match(
    C.scaleProblem([
      { key: "developing", label: "d1", minScore: 0 },
      { key: "competent", label: "c1", minScore: 0 },
    ])!,
    /increase/,
  );
  assert.match(C.scaleProblem([{ key: "developing", label: "d1", minScore: 0 }])!, /two or three/);
  assert.match(
    C.scaleProblem([
      { key: "developing", label: "d1", minScore: 0 },
      { key: "genius", label: "g1", minScore: 50 },
    ])!,
    /keys/,
  );
  assert.match(
    C.scaleProblem([
      { key: "competent", label: "c1", minScore: 0 },
      { key: "advanced", label: "a1", minScore: 50 },
    ])!,
    /developing/,
  );
});
test("LIB033 citations", () => {
  const book = {
    kind: "book" as const,
    authors: ["Kamau, Jane", "Peter Otieno"],
    year: 2021,
    title: "Financial Accounting",
    publisher: "Longhorn",
    city: "Nairobi",
    edition: "3rd",
  };
  assert.equal(
    L.format("apa", book),
    "Kamau, J., & Otieno, P. (2021). Financial Accounting (3rd ed.). Longhorn.",
  );
  assert.equal(
    L.format("harvard", book),
    "Kamau, J. and Otieno, P. (2021) Financial Accounting. Nairobi: Longhorn.",
  );
  assert.equal(
    L.format("ieee", book),
    "J. Kamau, P. Otieno, Financial Accounting. Nairobi: Longhorn, 2021.",
  );
  assert.equal(L.inText("apa", book), "(Kamau & Otieno, 2021)");
  assert.equal(L.inText("harvard", { ...book, authors: ["A B", "C D", "E F"] }), "(B et al. 2021)");
  assert.equal(L.inText("ieee", book, 4), "[4]");
  const web = {
    kind: "web" as const,
    authors: ["KNEC"],
    year: 2024,
    title: "Exam rules",
    url: "https://knec.ac.ke/rules",
    accessed: "1 Feb 2027",
  };
  assert.equal(L.format("apa", web), "KNEC (2024). Exam rules. https://knec.ac.ke/rules");
  assert.match(
    L.format("harvard", web),
    /Available at: https:\/\/knec.ac.ke\/rules \(Accessed: 1 Feb 2027\)/,
  );
  const j = {
    kind: "journal" as const,
    authors: ["Mwangi, S"],
    year: 2020,
    title: "Fish drying",
    journal: "Aqua Journal",
    volume: "12",
    pages: "40-55",
  };
  assert.equal(L.format("apa", j), "Mwangi, S. (2020). Fish drying. Aqua Journal, 12, 40-55.");
  assert.match(L.format("ieee", j), /vol. 12, pp. 40-55, 2020/);
  assert.match(L.citeProblem({ ...book, authors: [] })!, /author/);
  assert.match(L.citeProblem({ ...book, year: 1200 })!, /year/);
  assert.match(L.citeProblem({ ...web, url: "ftp://x" })!, /web address/);
  assert.match(L.citeProblem({ ...j, journal: undefined })!, /journal/);
  assert.equal(L.citeProblem(book), null);
  assert.equal(L.similarityBand(10).band, "low");
  assert.equal(L.similarityBand(25).band, "moderate");
  assert.equal(L.similarityBand(70).band, "high");
  assert.deepEqual(L.splitName("Jane Wanjiru Kamau"), { first: "Jane Wanjiru", last: "Kamau" });
});
test("LIB042 licences, LIB032 guides", () => {
  assert.equal(L.licenceProblem("cc0", "https://example.org/a", "Old maps"), null);
  assert.match(L.licenceProblem("all-rights", "https://example.org/a", "Old maps")!, /Licence/);
  assert.match(L.licenceProblem("cc0", "http://example.org/a", "Old maps")!, /https/);
  assert.equal(L.needsAttribution("cc-by"), true);
  assert.equal(L.needsAttribution("cc0"), false);
  assert.equal(
    L.guideProblem("skills", "finding-sources", "Finding sources", "x".repeat(60), ["a", "b"]),
    null,
  );
  assert.match(
    L.guideProblem("skills", "finding-sources", "Finding sources", "x".repeat(60), ["a"])!,
    /two steps/,
  );
  assert.match(L.guideProblem("blog", "abc", "Title", "x".repeat(60), [])!, /Kind/);
  assert.equal(L.progressPct([0, 1, 1, 9], 4), 50);
  assert.equal(L.progressPct([], 0), 0);
});
test("FIL009/015/029-033 file rules", () => {
  assert.equal(L.previewMode("image/png"), "inline");
  assert.equal(L.previewMode("application/pdf"), "inline");
  assert.equal(L.previewMode("text/plain"), "text");
  assert.equal(
    L.previewMode("application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    "download",
  );
  assert.equal(L.previewMode("image/svg+xml"), "download");
  assert.equal(L.ttlProblem(300), null);
  assert.match(L.ttlProblem(5)!, /30 seconds/);
  assert.equal(L.safeText("a\u0000b\tc"), "ab\tc");
  assert.equal(L.shareProblem("Handouts", "Week 1", "students"), null);
  assert.match(L.shareProblem("../x", "Week 1", "students")!, /Folder/);
  assert.match(L.shareProblem("A", "W", "students")!, /title/);
  assert.match(L.shareProblem("A", "Week", "public")!, /Visible/);
  assert.equal(L.jobProblem("image_optimize", "image/png"), null);
  assert.match(L.jobProblem("image_optimize", "video/mp4")!, /cannot be processed/);
  assert.match(L.jobProblem("zip", "x")!, /Job kinds/);
  assert.equal(L.jobProblem("doc_convert", "application/vnd.ms-powerpoint"), null);
  assert.equal(L.nextStatus(1, true), "done");
  assert.equal(L.nextStatus(1, false), "queued");
  assert.equal(L.nextStatus(3, false), "failed");
  assert.deepEqual(L.fitWithin(4000, 2000, 1600), { width: 1600, height: 800 });
  assert.deepEqual(L.fitWithin(800, 600, 1600), { width: 800, height: 600 });
  const a = L.ffmpegArgs("in file.mp4", "out.mp4", 720);
  assert.ok(a.includes("in file.mp4"));
  assert.ok(a.includes("scale=-2:720"));
  assert.ok(!a.some((x) => /[;&|]/.test(x)));
});
test("QBN023/024 translations", () => {
  assert.equal(L.translationProblem("Nini ni kodi?", ["A", "B"], 2), null);
  assert.match(L.translationProblem("Nini?", ["A"], 2)!, /Translate all 2/);
  assert.match(L.translationProblem("", [], 0)!, /question text/);
  assert.match(L.translationProblem("Q text", ["A", " "], 2)!, /blank/);
  assert.equal(L.TRANSLATION_FLOW.review.includes("approved"), true);
  assert.equal(L.sameShape(["a", "b"], ["x", "y"]), true);
  assert.equal(L.sameShape(null, ["x"]), false);
  assert.equal(
    L.localiseNumbers("Pay 1,234.50 now", { decimalSeparator: ",", thousandSeparator: "." }),
    "Pay 1.234,50 now",
  );
  assert.equal(
    L.localiseNumbers("Pay 1,234 now", { decimalSeparator: ".", thousandSeparator: " " }),
    "Pay 1 234 now",
  );
  assert.equal(
    L.localiseNumbers("Year 2027", { decimalSeparator: ",", thousandSeparator: "." }),
    "Year 2027",
  );
});
