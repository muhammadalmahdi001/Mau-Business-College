import test from "node:test";
import assert from "node:assert/strict";
import {
  currentVerification,
  isVerifiedEvidence,
  reviewProblem,
  statusAfterEdit,
  submitProblem,
  verifyProblem,
} from "../src/lib/portfolio-review-rules.js";

const d = (s: string) => new Date(s);

test("PORT012: an empty item cannot be sent for review", () => {
  assert.ok(submitProblem({ status: "draft", description: "  ", linkUrl: null, fileCount: 0 }));
  assert.equal(
    submitProblem({ status: "draft", description: "My project", linkUrl: null, fileCount: 0 }),
    null,
  );
  assert.equal(
    submitProblem({ status: "changes_requested", description: null, linkUrl: null, fileCount: 1 }),
    null,
  );
});
test("PORT012: submitted and approved items cannot be re-submitted", () => {
  assert.match(
    submitProblem({ status: "submitted", description: "x", linkUrl: null, fileCount: 0 }) ?? "",
    /waiting/,
  );
  assert.match(
    submitProblem({ status: "approved", description: "x", linkUrl: null, fileCount: 0 }) ?? "",
    /approved/,
  );
});
test("PORT012: reviewer cannot review own item, a draft, or ask for changes without a note", () => {
  const ok = {
    status: "submitted",
    decision: "approved",
    note: undefined,
    reviewerUserId: "t1",
    ownerUserId: "s1",
  };
  assert.equal(reviewProblem(ok), null);
  assert.match(reviewProblem({ ...ok, reviewerUserId: "s1" }) ?? "", /own/);
  assert.match(reviewProblem({ ...ok, status: "draft" }) ?? "", /sent for review/);
  assert.match(
    reviewProblem({ ...ok, decision: "changes_requested" }) ?? "",
    /what the student should change/,
  );
  assert.equal(
    reviewProblem({ ...ok, decision: "changes_requested", note: "Add the photo" }),
    null,
  );
  assert.ok(reviewProblem({ ...ok, decision: "maybe" }));
});
test("PORT012: editing content sends a reviewed item back to draft; a no-op edit keeps the status", () => {
  assert.equal(statusAfterEdit("approved", true), "draft");
  assert.equal(statusAfterEdit("submitted", true), "draft");
  assert.equal(statusAfterEdit("approved", false), "approved");
  assert.equal(statusAfterEdit("garbage", false), "draft");
});
test("PORT016: verification needs evidence, a method, a note when not verified, and a different verifier", () => {
  const ok = {
    outcome: "verified",
    method: "document_check",
    note: undefined,
    verifierUserId: "t1",
    ownerUserId: "s1",
    hasEvidence: true,
  };
  assert.equal(verifyProblem(ok), null);
  assert.match(verifyProblem({ ...ok, verifierUserId: "s1" }) ?? "", /own/);
  assert.match(verifyProblem({ ...ok, hasEvidence: false }) ?? "", /no link or file/);
  assert.match(verifyProblem({ ...ok, outcome: "rejected" }) ?? "", /note/);
  assert.equal(verifyProblem({ ...ok, outcome: "unverifiable", note: "Link is dead" }), null);
  assert.ok(verifyProblem({ ...ok, method: "gut feeling" }));
  assert.ok(verifyProblem({ ...ok, outcome: "great" }));
});
test("PORT016: the latest verification wins and only approved+verified counts as verified evidence", () => {
  const rows = [
    { outcome: "verified", createdAt: d("2026-10-01") },
    { outcome: "rejected", createdAt: d("2026-10-05") },
  ];
  assert.equal(currentVerification(rows), "rejected");
  assert.equal(currentVerification([]), "unverified");
  assert.equal(isVerifiedEvidence("approved", [rows[0]]), true);
  assert.equal(isVerifiedEvidence("approved", rows), false);
  assert.equal(isVerifiedEvidence("submitted", [rows[0]]), false);
});
