import test from "node:test";
import assert from "node:assert/strict";
import { advanceProblem, NEXT_STAGE, type ChainView } from "../src/lib/results-approval-rules.js";

const base: ChainView = {
  currentStage: "SUBMITTED",
  submittedBy: "t1",
  examiner1Id: null,
  examiner2Id: null,
  rejectionReason: null,
  isApproved: false,
};
const ex = (id: string) => ({ id, role: "EXAMINATION_OFFICER" });
const qa = (id: string) => ({ id, role: "QA_OFFICER" });

test("QA011: submitter cannot be examiner 1 or 2", () => {
  assert.match(advanceProblem(base, ex("t1"))!, /first examiner/);
  assert.match(
    advanceProblem({ ...base, currentStage: "EXAMINER_1", examiner1Id: "e1" }, ex("t1"))!,
    /second examiner/,
  );
});
test("QA011: examiner 2 must differ from examiner 1", () =>
  assert.match(
    advanceProblem({ ...base, currentStage: "EXAMINER_1", examiner1Id: "e1" }, ex("e1"))!,
    /can't also be the second/,
  ));
test("QA011: final sign-off needs a QA officer who was not an examiner", () => {
  const c: ChainView = {
    ...base,
    currentStage: "EXAMINER_2",
    examiner1Id: "e1",
    examiner2Id: "e2",
  };
  assert.match(advanceProblem(c, ex("e3"))!, /Only a QA officer/);
  assert.match(advanceProblem(c, qa("e1"))!, /not an examiner/);
  assert.match(advanceProblem(c, qa("e2"))!, /not an examiner/);
  assert.match(advanceProblem(c, qa("t1"))!, /trainer who submitted/);
  assert.equal(advanceProblem(c, qa("q1")), null);
});
test("QA011: a super admin may close a chain in a small institution", () =>
  assert.equal(
    advanceProblem(
      { ...base, currentStage: "EXAMINER_2", examiner1Id: "e1", examiner2Id: "e2" },
      { id: "e1", role: "SUPER_ADMIN" },
    ),
    null,
  ));
test("QA011: sent-back and published chains cannot advance", () => {
  assert.match(advanceProblem({ ...base, rejectionReason: "fix q3" }, ex("e1"))!, /sent back/);
  assert.match(
    advanceProblem({ ...base, currentStage: "PUBLISHED" }, qa("q1"))!,
    /already published/,
  );
  assert.match(advanceProblem({ ...base, currentStage: "WEIRD" }, qa("q1"))!, /not in a state/);
});
test("QA011: stages run in a fixed order", () =>
  assert.deepEqual(NEXT_STAGE, {
    SUBMITTED: "EXAMINER_1",
    EXAMINER_1: "EXAMINER_2",
    EXAMINER_2: "PUBLISHED",
  }));

import { effectiveEvidenceCount } from "../src/lib/compliance-mapping-rules.js";
test("REG008: a requirement filed with an evidence link counts as having evidence", () => {
  assert.equal(effectiveEvidenceCount(0, "https://x.test/policy.pdf"), 1);
  assert.equal(effectiveEvidenceCount(3, "https://x.test/policy.pdf"), 3);
  assert.equal(effectiveEvidenceCount(0, null), 0);
  assert.equal(effectiveEvidenceCount(0, "  "), 0);
});
