import test from "node:test";
import assert from "node:assert/strict";
import {
  certificateCodeFrom,
  certificateGrade,
  completionBadgeName,
  issueProblem,
  mergeHistory,
  revokeProblem,
} from "../src/lib/course-certificate-rules.js";
import { BADGE_NAME_MAX } from "../src/lib/badge-awards.js";

test("CER002: grade defaults to PASS and rejects free text", () => {
  assert.deepEqual(certificateGrade(undefined), { ok: true, value: "PASS" });
  assert.deepEqual(certificateGrade("  "), { ok: true, value: "PASS" });
  assert.deepEqual(certificateGrade("72%"), { ok: true, value: "72%" });
  assert.deepEqual(certificateGrade("merit"), { ok: true, value: "MERIT" });
  assert.equal(certificateGrade("<script>").ok, false);
  assert.equal(certificateGrade("x".repeat(40)).ok, false);
  assert.equal(certificateGrade(42).ok, false);
});
test("CER002: certificate code is random-looking and fixed shape", () => {
  assert.equal(certificateCodeFrom("a1b2c3d4e5f6"), "CC-A1B2-C3D4-E5F6");
  assert.notEqual(certificateCodeFrom("000000000001"), certificateCodeFrom("000000000002"));
  assert.match(certificateCodeFrom("zz"), /^CC-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
});
test("GAM002: completion badge name fits the badge-name limit", () => {
  assert.equal(completionBadgeName("Bookkeeping 1"), "Completed: Bookkeeping 1");
  assert.ok(completionBadgeName("A very long course title ".repeat(10)).length <= BADGE_NAME_MAX);
});
test("CER002: issue and revoke rules", () => {
  assert.ok(issueProblem({ enrolled: false, existing: null }));
  assert.match(issueProblem({ enrolled: true, existing: { revoked: false } }) ?? "", /already/);
  assert.equal(issueProblem({ enrolled: true, existing: { revoked: true } }), null);
  assert.equal(issueProblem({ enrolled: true, existing: null }), null);
  assert.match(revokeProblem({ alreadyRevoked: true, reason: "x" }) ?? "", /already/);
  assert.match(revokeProblem({ alreadyRevoked: false, reason: " " }) ?? "", /reason/);
  assert.equal(revokeProblem({ alreadyRevoked: false, reason: "Issued in error" }), null);
});
test("GAM013: history is newest first across all three sources", () => {
  const h = mergeHistory([
    { kind: "badge", title: "b", detail: null, at: new Date("2026-01-01") },
    { kind: "course_certificate", title: "c", detail: "PASS", at: new Date("2026-03-01") },
    { kind: "microcredential", title: "m", detail: null, at: new Date("2026-02-01") },
  ]);
  assert.deepEqual(
    h.map((x) => x.kind),
    ["course_certificate", "microcredential", "badge"],
  );
});

import {
  isCourseCertificateCode,
  publicCourseCertificateView,
} from "../src/lib/course-certificate-rules.js";
test("A24 CER003/CER024: public verify recognises course codes and never exposes the grade", () => {
  assert.equal(isCourseCertificateCode("cc-a1b2-c3d4-e5f6"), true);
  assert.equal(isCourseCertificateCode("TRX-4F9A21"), false);
  const v = publicCourseCertificateView({
    certificateCode: "CC-A1B2-C3D4-E5F6",
    revoked: true,
    issuedAt: new Date(0),
    studentName: "A B",
    courseTitle: "Bookkeeping",
  });
  assert.equal(v.revoked, true);
  assert.equal("grade" in v, false);
});
