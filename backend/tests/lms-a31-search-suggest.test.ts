import test from "node:test";
import assert from "node:assert/strict";
import {
  autocomplete,
  didYouMean,
  editDistance,
  queryLogEntry,
  summariseQueries,
} from "../src/lib/search-suggest-rules.ts";

test("SRCH023: edit distance", () => {
  assert.equal(editDistance("welding", "welding"), 0);
  assert.equal(editDistance("weldng", "welding"), 1);
  assert.ok(editDistance("abc", "abcdefgh", 2) > 2);
});
test("SRCH023: typos are corrected against the vocabulary, short words are left alone", () => {
  const v = ["Electrical Installation", "Plumbing Basics", "Welding"];
  assert.equal(didYouMean("electrcal instalation", v), "electrical installation");
  assert.equal(didYouMean("welding", v), null);
  assert.equal(didYouMean("zzz", v), null);
  assert.equal(didYouMean("plmbing", v), "plumbing");
});
test("SRCH023: autocomplete ranks prefix before word-prefix before substring, de-duplicates", () => {
  const c = [
    { text: "Advanced Plumbing", kind: "Programme" },
    { text: "Plumbing Basics", kind: "Unit" },
    { text: "plumbing basics", kind: "Lesson" },
    { text: "Unplumbed", kind: "x" },
  ];
  const r = autocomplete("plum", c);
  assert.equal(r[0].text, "Plumbing Basics");
  assert.equal(r[1].text, "Advanced Plumbing");
  assert.equal(r.length, 3);
  assert.deepEqual(autocomplete("p", c), []);
});
test("SRCH023: query log skips tiny and email-like input; analytics summarise", () => {
  assert.equal(queryLogEntry("a", 3), null);
  assert.equal(queryLogEntry("me@x.com", 3), null);
  assert.deepEqual(queryLogEntry("Welding  Safety", 0), { term: "welding safety", resultCount: 0 });
  const s = summariseQueries([
    { term: "a1", resultCount: 0 },
    { term: "a1", resultCount: 2 },
    { term: "b2", resultCount: 1 },
  ]);
  assert.equal(s.topTerms[0].term, "a1");
  assert.equal(s.zeroResultTerms[0].zero, 1);
});
