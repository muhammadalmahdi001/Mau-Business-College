import test from "node:test";
import assert from "node:assert/strict";
import { levelMessage, overallLevel, vblLevel } from "../src/lib/integration-admin-rules.js";

test("vbl level", () => {
  assert.equal(
    vblLevel({ configured: false, pending: 0, failed: 0, deadLetter: 5 }),
    "not_configured",
  );
  assert.equal(vblLevel({ configured: true, pending: 0, failed: 0, deadLetter: 1 }), "down");
  assert.equal(vblLevel({ configured: true, pending: 0, failed: 2, deadLetter: 0 }), "attention");
  assert.equal(vblLevel({ configured: true, pending: 101, failed: 0, deadLetter: 0 }), "attention");
  assert.equal(vblLevel({ configured: true, pending: 3, failed: 0, deadLetter: 0 }), "ok");
});
test("overall level", () => {
  assert.equal(overallLevel(["ok", "down"]), "down");
  assert.equal(overallLevel(["ok"], ["library"]), "attention");
  assert.equal(overallLevel(["ok"], ["a", "b", "c"]), "down");
  assert.equal(overallLevel(["not_configured", "not_configured"]), "not_configured");
  assert.equal(overallLevel(["ok", "not_configured"]), "ok");
});
test("message names unreadable sources", () => {
  assert.match(levelMessage("attention", ["library"]), /Could not read: library/);
});
