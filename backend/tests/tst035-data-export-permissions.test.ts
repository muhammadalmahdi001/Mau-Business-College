import test from "node:test";
import assert from "node:assert/strict";
import * as P from "../src/lib/audit-pack-rules.js";
import { exportable } from "../src/lib/export-authorization-service.js";
// A45 TST035 — data export permissions: who may export which evidence, what a bulk export may carry, and the guard on every export route.
const d = (s: string) => new Date(s);
const now = d("2027-03-01T00:00:00Z");
const req = (kinds: string[], over: Partial<P.PackRequest> = {}): P.PackRequest => ({
  kinds,
  from: d("2026-06-01"),
  to: d("2026-12-31"),
  purpose: "annual quality audit",
  ...over,
});
test("a learner or trainer has no export rights", () => {
  for (const r of ["STUDENT", "TRAINER", "ALUMNUS", "LIBRARIAN"])
    assert.match(P.requestProblem(req(["learning"]), r, now)!, /cannot export/);
});
test("a role may export only the kinds in its remit", () => {
  assert.equal(P.requestProblem(req(["learning", "grade_change"]), "REGISTRAR", now), null);
  assert.match(P.requestProblem(req(["moderation"]), "REGISTRAR", now)!, /moderation/);
  assert.match(P.requestProblem(req(["learning"]), "HR_OFFICER", now)!, /cannot export/);
  assert.equal(P.requestProblem(req(["trainer_activity"]), "HR_OFFICER", now), null);
  for (const k of P.KINDS) assert.equal(P.requestProblem(req([k]), "AUDITOR", now), null);
});
test("an export needs a purpose, sane dates and a known kind", () => {
  assert.match(P.requestProblem(req(["learning"], { purpose: "x" }), "AUDITOR", now)!, /why/);
  assert.match(
    P.requestProblem(
      req(["learning"], { from: d("2026-12-31"), to: d("2026-01-01") }),
      "AUDITOR",
      now,
    )!,
    /before/,
  );
  assert.match(
    P.requestProblem(req(["learning"], { to: d("2028-01-01") }), "AUDITOR", now)!,
    /future/,
  );
  assert.match(
    P.requestProblem(req(["learning"], { from: d("2024-01-01") }), "AUDITOR", now)!,
    /one year/,
  );
  assert.match(P.requestProblem(req(["secrets"]), "AUDITOR", now)!, /Unknown/);
  assert.match(P.requestProblem(req([]), "AUDITOR", now)!, /at least one/);
});
test("a bulk export never carries contact details", () => {
  for (const entity of ["students", "trainers"]) {
    const f = exportable(entity);
    assert.ok(!f.includes("email"));
    assert.ok(!f.includes("emergencyContactPhone"));
  }
  assert.deepEqual(exportable("not-a-dataset"), []);
});
test("a pack section is capped so one request cannot dump a whole table", () => {
  const rows = Array.from({ length: P.MAX_ROWS_PER_SECTION + 5 }, (_, i) => ({ i }));
  const pack = P.buildPack(
    {
      generatedAt: now,
      requestedBy: "u",
      purpose: "annual audit",
      from: d("2026-01-01"),
      to: d("2026-12-31"),
    },
    [{ kind: "learning", rows }],
  );
  assert.deepEqual(pack.truncated, ["learning"]);
  assert.equal(pack.counts.learning, P.MAX_ROWS_PER_SECTION);
});
test("grade-change actions are recognised, export actions are not", () => {
  assert.ok(P.isGradeChangeAction("GRADE_CHANGED"));
  assert.ok(P.isGradeChangeAction("RESULT_AMENDED"));
  assert.ok(!P.isGradeChangeAction("GRADE_EXPORT"));
  assert.ok(!P.isGradeChangeAction("LOGIN"));
});
