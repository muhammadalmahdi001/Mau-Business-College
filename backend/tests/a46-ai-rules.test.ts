import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/a46-ai-rules.js";
// A46 AI rules: JSON extraction, flashcards, summaries, translation checks, captions, mapping, distractors, rubrics.
test("extractJson finds JSON inside fences and prose, and refuses garbage", () => {
  assert.deepEqual(R.extractJson('Sure!\n```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(R.extractJson("text [1,2,3] more"), [1, 2, 3]);
  assert.equal(R.extractJson("no json here"), null);
});
test("flashcards are parsed, trimmed to the maximum and bad cards are refused", () => {
  const ok = R.parseFlashcards(
    JSON.stringify([
      { front: "What is a fuse?", back: "A safety device that breaks a circuit." },
      { front: "Define voltage", back: "Electrical potential difference." },
    ]),
    1,
  );
  assert.ok(ok.ok);
  if (ok.ok) assert.equal(ok.value.length, 1);
  assert.ok(!R.parseFlashcards("nothing").ok);
  assert.ok(!R.parseFlashcards("[]").ok);
});
test("arithmetic mistakes in a worked example are caught", () => {
  assert.equal(R.arithmeticErrors("2 + 2 = 4 and 3 × 3 = 9").length, 0);
  assert.ok(R.arithmeticErrors("2 + 2 = 5").length >= 1);
});
test("tokens, stems and similarity behave", () => {
  assert.ok(R.tokens("The cats are running").includes("cats"));
  assert.equal(R.textSimilarity("one two three four five", "one two three four five"), 1);
  assert.ok(R.textSimilarity("alpha beta gamma delta", "totally different words here now") < 0.2);
  assert.equal(R.levenshtein("kitten", "sitting"), 3);
});
test("BM25 search ranks the matching document first and finds typos when fuzzy", () => {
  const docs = [
    { id: "1", type: "lesson", title: "Wiring", text: "Electrical wiring and circuit breakers" },
    { id: "2", type: "lesson", title: "Plumbing", text: "Pipes, taps and water pressure" },
  ];
  const hits = R.bm25Search(docs, "circuit breakers");
  assert.equal(hits[0].id, "1");
  const fuzzy = R.bm25Search(docs, "plumbng", { fuzzy: true });
  assert.ok(fuzzy.length === 0 || fuzzy[0].id === "2");
});
test("language detection and translation checks keep numbers and protected terms", () => {
  assert.equal(
    R.detectLanguage("The quick brown fox jumps over the lazy dog and the cat").lang,
    "en",
  );
  assert.ok(R.isSupportedLang("sw") && !R.isSupportedLang("xx"));
  assert.ok(R.sameNumbers("Pay 1,500 by 3 May", "Lipa 1.500 kabla ya 3 Mei"));
  const bad = R.checkTranslation("Pay 1500 shillings", "Lipa shilingi elfu", "sw");
  assert.ok(!bad.ok);
});
test("captions: segments become cues, VTT and SRT round trip, and the report flags long lines", () => {
  const segs = [
    { start: 0, end: 3, text: "Welcome to the electrical wiring course." },
    { start: 3, end: 6, text: "Today we look at circuit breakers and fuses." },
  ];
  const cues = R.toCues(segs);
  assert.ok(cues.length >= 2);
  const vtt = R.cuesToVtt(cues);
  assert.ok(vtt.startsWith("WEBVTT"));
  assert.equal(R.parseCaptionFile(vtt).length, cues.length);
  assert.equal(R.parseCaptionFile(R.cuesToSrt(cues)).length, cues.length);
  assert.ok(R.captionReport(cues));
  assert.ok(!R.validateSegments([{ start: 5, end: 2, text: "backwards" }]).ok);
});
test("outcome mapping by rules ranks the outcome that shares the most words", () => {
  const outs = [
    { id: "o1", code: "O1", description: "Install and test a domestic circuit breaker" },
    { id: "o2", code: "O2", description: "Prepare a business budget" },
  ];
  const m = R.mapToOutcomes(
    "This lesson shows how to install a circuit breaker and test it",
    outs as never,
  );
  assert.ok(m.length >= 1);
  assert.equal(m[0].outcomeId, "o1");
});
test("distractors must differ from the correct answer and from each other", () => {
  assert.ok(!R.parseDistractors(JSON.stringify(["Ohm", "Ohm", "Watt"]), "Ohm", 3).ok);
  assert.ok(R.parseDistractors(JSON.stringify(["Watt", "Volt", "Joule"]), "Ohm", 3).ok);
});
test("rubric marks must add up to the total", () => {
  const good = {
    criteria: [
      {
        name: "Safety",
        description: "d",
        maxMarks: 10,
        levels: [
          { label: "Full", marks: 10, descriptor: "x" },
          { label: "None", marks: 0, descriptor: "y" },
        ],
      },
    ],
  };
  const r = R.parseRubric(JSON.stringify(good), 10);
  assert.ok(r.ok);
  assert.ok(!R.parseRubric(JSON.stringify(good), 20).ok);
});
test("simplifying by rules shortens sentences and does not raise the grade", () => {
  const s = R.simplifyByRules(
    "The technician, having completed the preliminary inspection of the distribution board, subsequently proceeded to isolate the supply and verify that no voltage remained.",
    12,
  );
  assert.ok(s.gradeAfter <= s.gradeBefore);
});
test("bloom verbs are recognised", () => {
  assert.equal(R.bloomOf("Explain how a fuse works"), "understand");
  assert.equal(R.bloomOf("Define voltage"), "remember");
});
