import test from "node:test";
import assert from "node:assert/strict";
import { resolveUnitScope } from "../src/lib/search-scope-rules.js";

test("SRCH013: a trainer searches only units they teach", () => {
  assert.deepEqual(resolveUnitScope({ role: "TRAINER", taughtUnitIds: ["u1", "u2"] }), {
    unitIds: ["u1", "u2"],
    problem: null,
  });
  assert.equal(
    resolveUnitScope({ role: "TRAINER", requestedUnitId: "u9", taughtUnitIds: ["u1"] }).problem,
    "You can only search units you teach.",
  );
  assert.deepEqual(
    resolveUnitScope({ role: "TRAINER", requestedUnitId: "u1", taughtUnitIds: ["u1"] }).unitIds,
    ["u1"],
  );
});
test("SRCH013: a trainer who teaches nothing finds nothing (empty list, not 'everything')", () => {
  assert.deepEqual(resolveUnitScope({ role: "TRAINER", taughtUnitIds: [] }).unitIds, []);
});
test("SRCH013: QA and coordinators search every unit; students cannot", () => {
  assert.equal(resolveUnitScope({ role: "QA_OFFICER", taughtUnitIds: [] }).unitIds, null);
  assert.deepEqual(
    resolveUnitScope({ role: "SUPER_ADMIN", requestedUnitId: "u3", taughtUnitIds: [] }).unitIds,
    ["u3"],
  );
  assert.ok(resolveUnitScope({ role: "STUDENT", taughtUnitIds: [] }).problem);
});
