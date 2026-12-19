// A30 MOB013/MOB020/ACC023 — service-worker and limited-data decisions (frontend/public/sw-rules.js).
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const R = createRequire(import.meta.url)("../../frontend/public/sw-rules.js");

test("MOB013: signed-in API data is never put in the shared cache", () =>
  assert.equal(R.shouldCacheApi(), false));
test("MOB013: only complete same-origin static files are cached (no 206 video, errors or cross-origin)", () => {
  assert.equal(R.shouldCacheStatic("script", 200, "basic"), true);
  assert.equal(R.shouldCacheStatic("video", 200, "basic"), false);
  assert.equal(R.shouldCacheStatic("image", 206, "basic"), false);
  assert.equal(R.shouldCacheStatic("image", 404, "basic"), false);
  assert.equal(R.shouldCacheStatic("image", 200, "opaque"), false);
});
test("MOB013: page navigations fall back to the app shell", () => {
  assert.equal(R.isNavigation("navigate", ""), true);
  assert.equal(R.isNavigation("cors", "document"), true);
  assert.equal(R.isNavigation("cors", "script"), false);
});
test("MOB020/ACC023: limited-data mode follows the setting, data saver or a 2G link", () => {
  assert.equal(R.limitedDataActive(true, undefined), true);
  assert.equal(R.limitedDataActive(false, undefined), false);
  assert.equal(R.limitedDataActive(false, { saveData: true }), true);
  assert.equal(R.limitedDataActive(false, { effectiveType: "2g" }), true);
  assert.equal(R.limitedDataActive(false, { effectiveType: "4g" }), false);
  assert.equal(R.pollInterval(60000, true), 240000);
  assert.equal(R.pollInterval(60000, false), 60000);
});
