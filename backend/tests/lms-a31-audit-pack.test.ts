import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/audit-pack-rules.ts";
const now = new Date("2026-10-26T10:00:00Z");
const ok = {
  kinds: ["learning"],
  from: new Date("2026-01-01"),
  to: new Date("2026-06-30"),
  purpose: "TVETA annual inspection",
};
test("REG020: role permissions per kind of evidence", () => {
  assert.deepEqual(R.allowedKinds("TRAINER"), []);
  assert.equal(R.requestProblem(ok, "REGISTRAR", now), null);
  assert.match(
    R.requestProblem({ ...ok, kinds: ["trainer_activity"] }, "REGISTRAR", now)!,
    /cannot export: trainer activity/,
  );
  assert.match(R.requestProblem(ok, "TRAINER", now)!, /cannot export evidence/);
  assert.equal(R.requestProblem({ ...ok, kinds: [...R.KINDS] }, "AUDITOR", now), null);
});
test("REG014-019: request validation", () => {
  assert.match(R.requestProblem({ ...ok, kinds: [] }, "QA_OFFICER", now)!, /at least one/);
  assert.match(R.requestProblem({ ...ok, kinds: ["nope"] }, "QA_OFFICER", now)!, /Unknown/);
  assert.match(R.requestProblem({ ...ok, purpose: "audit" }, "QA_OFFICER", now)!, /why/);
  assert.match(
    R.requestProblem({ ...ok, to: new Date("2025-01-01") }, "QA_OFFICER", now)!,
    /before/,
  );
  assert.match(
    R.requestProblem({ ...ok, to: new Date("2027-06-01") }, "QA_OFFICER", now)!,
    /future/,
  );
  assert.match(
    R.requestProblem(
      { ...ok, from: new Date("2024-01-01"), to: new Date("2026-06-30") },
      "QA_OFFICER",
      now,
    )!,
    /one year/,
  );
});
test("REG021: canonical hashing is order-independent and tamper-evident", () => {
  assert.equal(
    R.canonical({ b: 1, a: [2, { d: 1, c: 2 }] }),
    R.canonical({ a: [2, { c: 2, d: 1 }], b: 1 }),
  );
  const meta = {
    generatedAt: now,
    requestedBy: "u1",
    purpose: "inspection 2026",
    from: new Date("2026-01-01"),
    to: new Date("2026-06-30"),
  };
  const a = R.buildPack(meta, [{ kind: "learning", rows: [{ s: "A1", at: "x" }] }]);
  const b = R.buildPack(meta, [{ kind: "learning", rows: [{ at: "x", s: "A1" }] }]);
  assert.equal(a.sha256, b.sha256);
  assert.deepEqual(a.counts, { learning: 1 });
  assert.equal(R.integrity(a.content, a.sha256).storedIntact, true);
  assert.equal(R.integrity(a.content + " ", a.sha256).storedIntact, false);
  assert.equal(R.integrity(a.content, a.sha256, a.sha256.toUpperCase()).claimedMatches, true);
  assert.equal(R.integrity(a.content, a.sha256, "deadbeef").claimedMatches, false);
  assert.equal(R.integrity(a.content, a.sha256).claimedMatches, null);
});
test("REG014-019: sections are capped and flagged; grade-change actions recognised", () => {
  const rows = Array.from({ length: R.MAX_ROWS_PER_SECTION + 3 }, (_, i) => ({ i }));
  const p = R.buildPack(
    { generatedAt: now, requestedBy: "u", purpose: "inspection 2026", from: now, to: now },
    [{ kind: "assessment", rows }],
  );
  assert.equal(p.counts.assessment, R.MAX_ROWS_PER_SECTION);
  assert.deepEqual(p.truncated, ["assessment"]);
  assert.equal(R.isGradeChangeAction("SUBMISSION_GRADED"), true);
  assert.equal(R.isGradeChangeAction("GRADEBOOK_EXPORTED"), false);
  assert.equal(R.isGradeChangeAction("USER_LOGIN"), false);
  assert.equal(R.studentRef({ id: "x", studentNumber: "B13/1" }), "B13/1");
});
