import test from "node:test";
import assert from "node:assert/strict";
import {
  aiUsageRows,
  integrityRows,
  evaluationRows,
  platformUsageRows,
  entityRoleProblem,
} from "../src/lib/institution-report-rules.js";
test("RPT017 ai usage", () => {
  const r = aiUsageRows([
    {
      feature: "tutor",
      success: true,
      blockedBySafety: false,
      errorReason: "fallback:openai",
      latencyMs: 100,
      promptChars: 10,
      responseChars: 5,
    },
    {
      feature: "tutor",
      success: false,
      blockedBySafety: true,
      errorReason: "blocked_by_safety",
      latencyMs: 20,
      promptChars: 4,
      responseChars: 0,
    },
  ]);
  assert.equal(r[0].Requests, 2);
  assert.equal(r[0]["Served by fallback provider"], 1);
  assert.equal(r[0]["Blocked by safety"], 1);
  assert.match(String(r[0].Cost), /pricing/);
});
test("RPT024 integrity", () => {
  const d = new Date("2026-10-01"),
    e = new Date("2026-10-05");
  const r = integrityRows([
    { status: "upheld", raisedBy: "TRAINER", assignedToId: "u", createdAt: d, decidedAt: e },
    {
      status: "under_review",
      raisedBy: "AI_FLAG",
      assignedToId: null,
      createdAt: d,
      decidedAt: null,
    },
  ]);
  assert.equal(r.find((x) => x.Measure === "Average days to a decision")!.Value, 4);
  assert.equal(r.find((x) => x.Measure === "Cases not yet assigned (open)")!.Value, 1);
});
test("RPT025 small groups held back", () => {
  const f = (n: number, c: string) =>
    Array.from({ length: n }, () => ({ courseId: c, courseTitle: c, type: "course", rating: 4 }));
  const r = evaluationRows([...f(5, "A"), ...f(2, "B")]);
  assert.equal(r.length, 2);
  assert.equal(r[0].Course, "A");
  assert.match(r[1].Course, /held back/);
});
test("RPT018 + gates", () => {
  assert.equal(
    platformUsageRows([
      { courseId: "1", courseTitle: "X", views: [{ userId: "a" }, { userId: "a" }], downloads: 3 },
    ])[0]["Distinct viewers"],
    1,
  );
  assert.ok(entityRoleProblem("ai-usage", "REGISTRAR", true));
  assert.equal(entityRoleProblem("integrity", "REGISTRAR", true), null);
  assert.equal(entityRoleProblem("finance", "FINANCE_OFFICER", true), null);
  assert.ok(entityRoleProblem("finance", "STUDENT", false));
});
