import test from "node:test";
import assert from "node:assert/strict";
import {
  canAddEvidence,
  checkDecision,
  checkEvidenceInput,
  checkReview,
  newTrackingCode,
} from "../src/lib/rpl-evidence-rules.ts";

test("CMP032: evidence needs title, description and a file or https link", () => {
  assert.match(
    checkEvidenceInput({
      title: "x",
      description: "long enough text",
      evidenceUrl: "https://a.b",
    })!,
    /title/,
  );
  assert.match(checkEvidenceInput({ title: "Logbook", description: "short" })!, /Describe/);
  assert.match(
    checkEvidenceInput({ title: "Logbook", description: "ten years of logs" })!,
    /Attach/,
  );
  assert.match(
    checkEvidenceInput({
      title: "Logbook",
      description: "ten years of logs",
      evidenceUrl: "ftp://x",
    })!,
    /http/,
  );
  assert.equal(
    checkEvidenceInput({ title: "Logbook", description: "ten years of logs", fileAssetId: "m1" }),
    null,
  );
});
test("CMP032: rejection needs a reason; decided applications are closed", () => {
  assert.match(checkReview({ status: "rejected", note: "" })!, /why/);
  assert.equal(checkReview({ status: "accepted" }), null);
  assert.match(canAddEvidence("decided")!, /decided/);
  assert.equal(canAddEvidence("assessing"), null);
});
test("CMP032: credit needs accepted evidence, none pending, and named units", () => {
  const u = ["UNIT1"];
  assert.equal(checkDecision({ decision: "denied", creditedUnits: [], evidence: [] }), null);
  assert.match(
    checkDecision({ decision: "full_credit", creditedUnits: u, evidence: [] })!,
    /at least one/,
  );
  assert.match(
    checkDecision({
      decision: "full_credit",
      creditedUnits: u,
      evidence: [{ status: "pending" }],
    })!,
    /Review every/,
  );
  assert.match(
    checkDecision({
      decision: "partial_credit",
      creditedUnits: u,
      evidence: [{ status: "rejected" }],
    })!,
    /No evidence was accepted/,
  );
  assert.match(
    checkDecision({
      decision: "partial_credit",
      creditedUnits: [],
      evidence: [{ status: "accepted" }],
    })!,
    /unit/,
  );
  assert.equal(
    checkDecision({
      decision: "full_credit",
      creditedUnits: u,
      evidence: [{ status: "accepted" }, { status: "rejected" }],
    }),
    null,
  );
});
test("CMP032: tracking codes are RPL- plus 8 unambiguous characters", () => {
  assert.match(newTrackingCode(), /^RPL-[A-HJ-NP-Z2-9]{8}$/);
});
