// Batch A5 — CMP: unit prerequisite validation, curriculum snapshot diff, dependant units.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  validateUnitPrerequisites,
  diffSnapshots,
  dependantUnitIds,
} from "../src/lib/curriculum-rules.ts";

const units = [
  { id: "a", prerequisiteUnitIds: [] as string[] },
  { id: "b", prerequisiteUnitIds: ["a"] },
  { id: "c", prerequisiteUnitIds: ["b"] },
  { id: "d", prerequisiteUnitIds: [] as string[] },
];

test("prerequisites: self, duplicates, foreign units and loops are refused", () => {
  assert.match(validateUnitPrerequisites("a", ["a"], units)!, /own prerequisite/);
  assert.match(validateUnitPrerequisites("d", ["a", "a"], units)!, /once/);
  assert.match(validateUnitPrerequisites("d", ["zzz"], units)!, /same programme/);
  assert.match(validateUnitPrerequisites("a", ["c"], units)!, /loop/);
  assert.equal(validateUnitPrerequisites("d", ["c"], units), null);
  assert.equal(validateUnitPrerequisites("d", [], units), null);
});

test("dependants follow chains", () => {
  assert.deepEqual(dependantUnitIds("a", units).sort(), ["b", "c"]);
  assert.deepEqual(dependantUnitIds("c", units), []);
  assert.deepEqual(dependantUnitIds("d", units), []);
});

const u = (id: string, over: object = {}) => ({
  id,
  code: id.toUpperCase(),
  title: id,
  semester: 1,
  creditHours: 3,
  learningOutcomes: [],
  prerequisiteUnitIds: [],
  ...over,
});

test("snapshot diff reports added, removed, changed and programme edits", () => {
  const a = { programme: { name: "P", deliveryMode: "Full-time" }, units: [u("a"), u("b")] };
  const b = {
    programme: { name: "P2", deliveryMode: "Full-time" },
    units: [u("a", { creditHours: 4, prerequisiteUnitIds: ["x"] }), u("c")],
  };
  const d = diffSnapshots(a, b);
  assert.deepEqual(
    d.added.map((x) => x.id),
    ["c"],
  );
  assert.deepEqual(
    d.removed.map((x) => x.id),
    ["b"],
  );
  assert.deepEqual(Object.keys(d.changed[0].fields).sort(), ["creditHours", "prerequisiteUnitIds"]);
  assert.deepEqual(d.programme, { name: { from: "P", to: "P2" } });
  assert.deepEqual(diffSnapshots(a, a), { added: [], removed: [], changed: [], programme: {} });
});
