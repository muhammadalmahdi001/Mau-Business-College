import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/curriculum-map-rules.ts";
test("CMP006/007/008: element and criterion checks", () => {
  assert.match(R.checkElement({ text: "abc" })!, /5 to 300/);
  assert.equal(R.checkElement({ text: "Prepare the work area" }), null);
  assert.match(
    R.checkCriterion({ text: "Isolates power before work", kind: "other" })!,
    /performance or knowledge/,
  );
  assert.equal(
    R.checkCriterion({ text: "Explains the isolation procedure", kind: "knowledge" }),
    null,
  );
  assert.deepEqual(R.reorder(["a", "b", "c"], "c", 1), ["c", "a", "b"]);
  assert.deepEqual(R.reorder(["a", "b", "c"], "a", 99), ["b", "c", "a"]);
  assert.equal(R.reorder(["a"], "z", 1), null);
});
test("CMP010: gaps show criteria no assessment checks", () => {
  const cr = [
    { id: "1", elementId: "e", kind: "performance", text: "x" },
    { id: "2", elementId: "e", kind: "knowledge", text: "y" },
    { id: "3", elementId: "e", kind: "knowledge", text: "z" },
  ];
  const g = R.mappingGaps(cr, [{ criterionId: "1", assessmentId: "a" }]);
  assert.equal(g.mapped, 1);
  assert.equal(g.percent, 33);
  assert.equal(g.knowledgeUnmapped, 2);
  assert.equal(R.mappingGaps([], []).percent, 0);
  assert.match(R.checkLink("c1", ["c2"])!, /not set against/);
  assert.equal(R.checkLink("c1", ["c1"]), null);
  assert.equal(R.checkLink("c1", []), null);
});
test("CMP017: assessor assignment", () => {
  assert.match(R.checkAssessor([], "u", false)!, /Only trainers/);
  assert.match(R.checkAssessor(["u"], "u", true)!, /already/);
  assert.equal(R.checkAssessor([], "u", true), null);
  assert.equal(R.mayAssess([], "x", false), true);
  assert.equal(R.mayAssess(["a"], "x", false), false);
  assert.equal(R.mayAssess(["a"], "x", true), true);
});
test("CMP019: only real status changes are recorded", () => {
  assert.equal(R.statusEvent("competent", "competent", "u", null), null);
  assert.equal(R.statusEvent("developing", "bogus", "u", null), null);
  const e = R.statusEvent(null, "developing", "u", "  first evidence ")!;
  assert.equal(e.level, null);
  assert.equal(e.reason, "first evidence");
  const t = R.historyTimeline([
    { ...e, at: new Date(1) },
    { ...e, at: new Date(5) },
  ]);
  assert.equal(t[0].at.getTime(), 5);
});
test("CMP030: CSV export quotes and neutralises formulas", () => {
  const csv = R.mapToCsv([
    {
      programme: "P",
      unit: "U",
      competency: "C",
      element: 'He said "go"',
      criterionKind: "performance",
      criterion: "=SUM(A1)",
      assessments: ["A1", "A2"],
    },
  ]);
  const [head, row] = csv.split("\n");
  assert.match(head, /^Programme,Unit/);
  assert.ok(row.includes('"He said ""go"""'));
  assert.ok(row.includes("'=SUM(A1)"));
  assert.ok(row.endsWith("A1; A2"));
});
