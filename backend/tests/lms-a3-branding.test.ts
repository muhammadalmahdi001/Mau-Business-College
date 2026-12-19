// Batch A3 — LMS002: configured name/logo reach generated documents.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  resolveBranding,
  letterheadHtml,
  INSTITUTION_NAME,
  LOGO_DATA_URI,
} from "../src/lib/brand.js";
import { buildResultsSlipHtml } from "../src/lib/exam-reports.js";

const PNG = "data:image/png;base64,iVBORw0KGgo=";

test("resolveBranding falls back to bundled name and logo", () => {
  assert.deepEqual(resolveBranding(null), {
    institutionName: INSTITUTION_NAME,
    logoSrc: LOGO_DATA_URI,
  });
  assert.equal(resolveBranding({ institutionName: "  " }).institutionName, INSTITUTION_NAME);
});

test("resolveBranding uses a data URI or https logo but ignores relative paths and scripts", () => {
  assert.equal(resolveBranding({ institutionName: "Acme", logoUrl: PNG }).logoSrc, PNG);
  assert.equal(
    resolveBranding({ logoUrl: "https://cdn.example.com/l.png" }).logoSrc,
    "https://cdn.example.com/l.png",
  );
  assert.equal(resolveBranding({ logoUrl: "/logo.jpg" }).logoSrc, LOGO_DATA_URI); // cannot resolve in a saved HTML file
  assert.equal(resolveBranding({ logoUrl: "javascript:alert(1)" }).logoSrc, LOGO_DATA_URI);
});

test("letterhead escapes name and logo", () => {
  const h = letterheadHtml("T", 'A"<b>', 'https://x/"onerror="y');
  assert.ok(!h.includes('"onerror="'));
  assert.ok(h.includes("&lt;b&gt;"));
});

test("results slip carries the configured name and logo", () => {
  const html = buildResultsSlipHtml({
    studentUserId: "u1",
    assessmentTitle: "CAT 1",
    unitTitle: "Unit",
    score: 45,
    totalMarks: 100,
    feedback: null,
    gradedAt: null,
    institutionName: "Acme College",
    logoSrc: PNG,
  });
  assert.ok(html.includes("Acme College"));
  assert.ok(html.includes(PNG));
  assert.ok(!html.includes(LOGO_DATA_URI));
});
