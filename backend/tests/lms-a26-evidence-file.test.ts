import test from "node:test";
import assert from "node:assert/strict";
import {
  evidenceInputProblem,
  canAttachAsset,
  fileEvidenceUrl,
  isFileEvidenceUrl,
  EVIDENCE_VIEW_ROLES,
  EVIDENCE_UPLOAD_ROLES,
} from "../src/lib/compliance-evidence-rules.ts";

test("evidence needs exactly one of link or file", () => {
  assert.match(evidenceInputProblem({})!, /either/);
  assert.match(evidenceInputProblem({ url: "https://a.org/x", fileAssetId: "m1" })!, /either/);
  assert.equal(evidenceInputProblem({ url: "https://a.org/x" }), null);
  assert.equal(evidenceInputProblem({ fileAssetId: "m1", note: "Signed copy" }), null);
});
test("link must be http(s); note is capped", () => {
  assert.match(evidenceInputProblem({ url: "ftp://x" })!, /http/);
  assert.match(evidenceInputProblem({ fileAssetId: "m1", note: "x".repeat(501) })!, /too long/);
});
test("only the uploader or a super admin attaches a file", () => {
  assert.match(canAttachAsset(null, { id: "u1", role: "QA_OFFICER" })!, /not found/);
  assert.match(
    canAttachAsset({ ownerUserId: "u2" }, { id: "u1", role: "QA_OFFICER" })!,
    /uploaded yourself/,
  );
  assert.equal(canAttachAsset({ ownerUserId: "u1" }, { id: "u1", role: "QA_OFFICER" }), null);
  assert.equal(canAttachAsset({ ownerUserId: "u2" }, { id: "u1", role: "SUPER_ADMIN" }), null);
});
test("file versions use a media: marker; auditors can view, only QA/super admin upload", () => {
  assert.equal(fileEvidenceUrl("abc"), "media:abc");
  assert.ok(isFileEvidenceUrl("media:abc") && !isFileEvidenceUrl("https://x"));
  assert.ok(EVIDENCE_VIEW_ROLES.includes("AUDITOR"));
  assert.ok(!(EVIDENCE_UPLOAD_ROLES as readonly string[]).includes("AUDITOR"));
});
