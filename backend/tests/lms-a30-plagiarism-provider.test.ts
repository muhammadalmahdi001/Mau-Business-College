import test from "node:test";
import assert from "node:assert/strict";
import {
  buildRequest,
  MAX_TEXT_CHARS,
  parseResponse,
  providerConfig,
} from "../src/lib/plagiarism-provider-rules.ts";

test("INTG020: not configured until https URL and key are both set", () => {
  assert.equal(providerConfig({}).configured, false);
  assert.equal(
    providerConfig({ PLAGIARISM_PROVIDER_URL: "http://x.test", PLAGIARISM_PROVIDER_KEY: "k" })
      .configured,
    false,
  );
  const ok = providerConfig({
    PLAGIARISM_PROVIDER_URL: "https://u:p@api.check.test/v1",
    PLAGIARISM_PROVIDER_KEY: "k",
    PLAGIARISM_PROVIDER_NAME: "Turn It!",
  });
  assert.equal(ok.configured, true);
  assert.equal(ok.name, "turnit");
  assert.doesNotMatch(ok.url!, /p@/);
});
test("INTG020: long text is truncated and flagged", () => {
  const r = buildRequest("a".repeat(MAX_TEXT_CHARS + 5), "s1");
  assert.equal(r.truncated, true);
  assert.equal(JSON.parse(r.body).text.length, MAX_TEXT_CHARS);
});
test("INTG020: response must have a 0-100 score; bad sources are dropped, not trusted", () => {
  assert.match(parseResponse(null) as string, /JSON/);
  assert.match(parseResponse({ score: 140 }) as string, /0 to 100/);
  const r = parseResponse({
    score: 33.33,
    sources: [
      { title: "Wiki", url: "javascript:alert(1)", percent: 250 },
      { percent: "x" },
      "junk",
    ],
  }) as any;
  assert.equal(r.score, 33.3);
  assert.equal(r.sources.length, 1);
  assert.equal(r.sources[0].url, null);
  assert.equal(r.sources[0].percent, 100);
});
