import test from "node:test";
import assert from "node:assert/strict";
import * as C from "../src/lib/content-admin-rules.js";
// A45 TST009 — content publication: lesson states, catalogue counts and unpublishing.
test("lesson buckets", () => {
  assert.equal(C.lessonBucket({ isPublished: true, approvalStatus: "approved" }), "published");
  assert.equal(
    C.lessonBucket({ isPublished: false, approvalStatus: "pending_review" }),
    "pendingReview",
  );
  assert.equal(C.lessonBucket({ isPublished: false, approvalStatus: "rejected" }), "rejected");
  assert.equal(C.lessonBucket({ isPublished: false, approvalStatus: "draft" }), "draft");
});
test("catalogue counts lessons and assessments per course", () => {
  const rows = C.buildCatalogue(
    [
      { id: "c1", title: "A", publishedAt: new Date() },
      { id: "c2", title: "B", publishedAt: null },
    ],
    [
      { courseId: "c1", isPublished: true, approvalStatus: "approved" },
      { courseId: "c1", isPublished: false, approvalStatus: "draft" },
      { courseId: "c2", isPublished: false, approvalStatus: "pending_review" },
    ],
    [
      { courseId: "c1", isDraft: false, resultsPublished: true },
      { courseId: "c1", isDraft: true, resultsPublished: false },
    ],
  );
  const c1 = rows.find((r: any) => r.id === "c1" || r.courseId === "c1") as any;
  assert.ok(c1);
  assert.equal(c1.lessons.total, 2);
  assert.equal(c1.lessons.published, 1);
  assert.equal(c1.assessments.total, 2);
  const t = C.catalogueTotals(rows) as any;
  assert.ok(t);
});
test("unpublish needs a published lesson and a real reason", () => {
  assert.match(C.unpublishProblem(null, "x")!, /not found/);
  assert.match(C.unpublishProblem({ isPublished: false }, "long enough")!, /not published/);
  assert.match(C.unpublishProblem({ isPublished: true }, "abc")!, /at least 5/);
  assert.match(C.unpublishProblem({ isPublished: true }, "x".repeat(501))!, /too long/);
  assert.equal(C.unpublishProblem({ isPublished: true }, "Out of date"), null);
});
test("content admin roles do not include learners", () => {
  for (const r of ["STUDENT", "APPLICANT", "ALUMNUS"])
    assert.ok(!(C.CONTENT_ADMIN_ROLES as readonly string[]).includes(r));
});
