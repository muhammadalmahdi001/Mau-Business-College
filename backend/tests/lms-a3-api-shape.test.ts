// Batch A3 — LMS031 / LMS008 static guards (no database needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("LMS031: import endpoints answer errors as { message }, like the rest of the API", () => {
  const src = readFileSync(new URL("../src/routes/data-import.ts", import.meta.url), "utf8");
  assert.equal(/res\.status\(\d+\)\.json\(\{\s*error:/.test(src), false);
});

test("LMS008: media delete checks block usage for every asset, not just course-scoped ones", () => {
  // A21: the usage query moved to lib/media-usage-db.ts (A11 TRN008); the route must still call it before deleting
  const src = readFileSync(new URL("../src/routes/media.ts", import.meta.url), "utf8");
  const usage = readFileSync(new URL("../src/lib/media-usage-db.ts", import.meta.url), "utf8");
  assert.match(usage, /"blocks"::text LIKE/);
  // A36 FIL026/027: the delete itself now goes through removeFile (recovery bin / second approver), after the usage check
  assert.match(src, /findAssetUsage\(asset\.id\)[\s\S]*removeFile\(/);
  assert.match(src, /mediaRouter\.get\("\/library"/);
});
