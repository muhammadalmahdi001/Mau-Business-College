import test from "node:test";
import assert from "node:assert/strict";
import { canRemove, checkEvidence } from "../src/lib/quality-evidence-rules.ts";
const ok = {
  targetType: "corrective_action",
  targetId: "a1",
  title: "Signed minutes",
  url: "https://x.org/m.pdf",
};
test("FDB020: evidence needs a known target, a title and exactly one of file or https link", () => {
  assert.equal(checkEvidence(ok), null);
  assert.match(checkEvidence({ ...ok, targetType: "other" })!, /corrective/);
  assert.match(checkEvidence({ ...ok, title: "ab" })!, /title/);
  assert.match(checkEvidence({ ...ok, url: null })!, /file or give a link/);
  assert.match(checkEvidence({ ...ok, fileAssetId: "m1" })!, /not both/);
  assert.match(checkEvidence({ ...ok, url: "http://x.org" })!, /https/);
  assert.equal(checkEvidence({ ...ok, url: null, fileAssetId: "m1" }), null);
});
test("FDB020: removal is limited to the author unless a manager; closed records are manager-only", () => {
  assert.equal(canRemove(false, "u1", "u1", "open"), null);
  assert.match(canRemove(false, "u1", "u2", "open")!, /you added/);
  assert.match(canRemove(false, "u1", "u1", "closed")!, /manager/);
  assert.equal(canRemove(true, "u1", "u2", "closed"), null);
});
