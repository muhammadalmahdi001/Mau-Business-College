import test from "node:test";
import assert from "node:assert/strict";
import {
  checkSettings,
  enabledStages,
  firstOrder,
  nextOrder,
  parseSettings,
  strandedOnDisable,
} from "../src/lib/workflow-config-rules.ts";
import {
  checkClone,
  newUnitCode,
  remapPrerequisites,
} from "../src/lib/programme-expansion-rules.ts";
const st = [{ order: 1 }, { order: 2 }, { order: 3 }];
test("EXTN016: settings parse defensively and cannot disable every stage", () => {
  assert.deepEqual(parseSettings(null), { disabledStageOrders: [] });
  assert.deepEqual(parseSettings({ disabledStageOrders: [3, 1, 1, "x"] }), {
    disabledStageOrders: [1, 3],
  });
  assert.match(checkSettings(st, { disabledStageOrders: [9] })!, /does not exist/);
  assert.match(checkSettings(st, { disabledStageOrders: [1, 2, 3] })!, /At least one/);
  assert.equal(checkSettings(st, { disabledStageOrders: [2] }), null);
});
test("EXTN016: disabled stages are skipped when starting and approving", () => {
  const s = { disabledStageOrders: [1, 3] };
  assert.equal(firstOrder(st, s), 2);
  assert.equal(nextOrder(st, s, 2), null);
  assert.equal(nextOrder(st, { disabledStageOrders: [2] }, 1), 3);
  assert.equal(enabledStages(st, s).length, 1);
  assert.equal(strandedOnDisable([1, 2, 2], { disabledStageOrders: [2] }), 2);
});
test("EXTN018: clone input checks and unit remapping", () => {
  const ok = { name: "Solar Installation", slug: "solar-installation", durationSemesters: 4 };
  assert.equal(checkClone(ok, false), null);
  assert.match(checkClone({ ...ok, slug: "Solar Inst" }, false)!, /lower-case/);
  assert.match(checkClone(ok, true)!, /already exists/);
  assert.match(checkClone({ ...ok, durationSemesters: 20 }, false)!, /1 to 12/);
  assert.equal(newUnitCode("EE101", "sol-1"), "SOL1-EE101");
  assert.deepEqual(remapPrerequisites(["a", "zz"], new Map([["a", "b"]])), ["b"]);
});
