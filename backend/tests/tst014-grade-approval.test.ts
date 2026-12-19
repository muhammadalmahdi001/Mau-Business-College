import test from "node:test";
import assert from "node:assert/strict";
import { decideGrading } from "../src/lib/grade-rules.js";
import { advanceProblem, NEXT_STAGE, type ChainView } from "../src/lib/results-approval-rules.js";
// A45 TST014 — grade approval: who may change marks, and the four-eyes approval chain.
const base: ChainView = {
  currentStage: "SUBMITTED",
  submittedBy: "t1",
  examiner1Id: null,
  examiner2Id: null,
  rejectionReason: null,
  isApproved: false,
};
test("a trainer who does not teach the course cannot grade it", () => {
  const d = decideGrading({ role: "TRAINER", teaches: false, resultsApprovedAt: null });
  assert.equal(d.ok, false);
  assert.equal((d as any).status, 403);
});
test("approved results are locked for everyone", () => {
  for (const role of ["TRAINER", "EXAMINATION_OFFICER", "SUPER_ADMIN"]) {
    const d = decideGrading({ role, teaches: true, resultsApprovedAt: new Date() });
    assert.equal(d.ok, false);
    assert.equal((d as any).code, "RESULTS_APPROVED");
  }
});
test("marks are frozen for trainers while results are under review, not for examination staff", () => {
  assert.equal(
    (
      decideGrading({
        role: "TRAINER",
        teaches: true,
        resultsApprovedAt: null,
        resultsSubmittedForApprovalAt: new Date(),
      }) as any
    ).code,
    "UNDER_REVIEW",
  );
  assert.equal(
    decideGrading({
      role: "EXAMINATION_OFFICER",
      teaches: false,
      resultsApprovedAt: null,
      resultsSubmittedForApprovalAt: new Date(),
    }).ok,
    true,
  );
});
test("the submitter cannot examine their own results", () => {
  assert.match(advanceProblem(base, { id: "t1", role: "EXAMINATION_OFFICER" })!, /submitted/);
  assert.equal(advanceProblem(base, { id: "e1", role: "EXAMINATION_OFFICER" }), null);
});
test("examiner 1 cannot also be examiner 2", () => {
  assert.match(
    advanceProblem(
      { ...base, currentStage: "EXAMINER_1", examiner1Id: "e1" },
      { id: "e1", role: "EXAMINATION_OFFICER" },
    )!,
    /can't also be the second/,
  );
  assert.equal(
    advanceProblem(
      { ...base, currentStage: "EXAMINER_1", examiner1Id: "e1" },
      { id: "e2", role: "EXAMINATION_OFFICER" },
    ),
    null,
  );
});
test("final sign-off is QA or super admin, and not an examiner on the same results", () => {
  const c = { ...base, currentStage: "EXAMINER_2", examiner1Id: "e1", examiner2Id: "e2" };
  assert.match(advanceProblem(c, { id: "x", role: "REGISTRAR" })!, /QA officer/);
  assert.match(advanceProblem(c, { id: "e1", role: "QA_OFFICER" })!, /not an examiner/);
  assert.equal(advanceProblem(c, { id: "q1", role: "QA_OFFICER" }), null);
  assert.equal(advanceProblem(c, { id: "e1", role: "SUPER_ADMIN" }), null);
});
test("results sent back must be resubmitted; published results cannot advance", () => {
  assert.match(
    advanceProblem(
      { ...base, rejectionReason: "wrong" },
      { id: "e1", role: "EXAMINATION_OFFICER" },
    )!,
    /sent back/,
  );
  assert.match(
    advanceProblem({ ...base, currentStage: "PUBLISHED" }, { id: "e1", role: "QA_OFFICER" })!,
    /already published/,
  );
  assert.ok(advanceProblem({ ...base, currentStage: "???" }, { id: "e1", role: "QA_OFFICER" }));
});
test("stages advance in order", () => {
  assert.deepEqual(
    [NEXT_STAGE.SUBMITTED, NEXT_STAGE.EXAMINER_1, NEXT_STAGE.EXAMINER_2],
    ["EXAMINER_1", "EXAMINER_2", "PUBLISHED"],
  );
});
