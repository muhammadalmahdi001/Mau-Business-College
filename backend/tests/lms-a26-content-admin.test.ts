import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCatalogue,
  catalogueTotals,
  lessonBucket,
  unpublishProblem,
  CONTENT_ADMIN_ROLES,
} from "../src/lib/content-admin-rules.ts";

test("lessonBucket separates review states from publish state", () => {
  assert.equal(lessonBucket({ isPublished: true, approvalStatus: "approved" }), "published");
  assert.equal(lessonBucket({ isPublished: false, approvalStatus: "approved" }), "draft");
  assert.equal(
    lessonBucket({ isPublished: false, approvalStatus: "pending_review" }),
    "pendingReview",
  );
  assert.equal(lessonBucket({ isPublished: true, approvalStatus: "rejected" }), "rejected");
});

test("buildCatalogue counts per course and ignores orphans", () => {
  const rows = buildCatalogue(
    [
      { id: "c1", title: "B", publishedAt: new Date() },
      { id: "c2", title: "A", publishedAt: null },
    ],
    [
      { courseId: "c1", isPublished: true, approvalStatus: "approved" },
      { courseId: "c1", isPublished: false, approvalStatus: "pending_review" },
      { courseId: "zz", isPublished: true, approvalStatus: "approved" },
    ],
    [
      { courseId: "c2", isDraft: true, resultsPublished: false },
      { courseId: "c2", isDraft: false, resultsPublished: true },
    ],
  );
  assert.deepEqual(
    rows.map((r) => r.courseId),
    ["c2", "c1"],
  ); // sorted by title
  const c1 = rows.find((r) => r.courseId === "c1")!;
  assert.equal(c1.lessons.published, 1);
  assert.equal(c1.lessons.pendingReview, 1);
  assert.equal(c1.lessons.total, 2);
  assert.equal(c1.courseLive, true);
  const c2 = rows.find((r) => r.courseId === "c2")!;
  assert.deepEqual(c2.assessments, { draft: 1, published: 1, resultsPublished: 1, total: 2 });
  const t = catalogueTotals(rows);
  assert.equal(t.courses, 2);
  assert.equal(t.lessons.total, 2);
  assert.equal(t.assessments.total, 2);
});

test("unpublishProblem demands a published lesson and a reason", () => {
  assert.equal(unpublishProblem(null, "because"), "Lesson not found.");
  assert.match(unpublishProblem({ isPublished: false }, "because")!, /not published/);
  assert.match(unpublishProblem({ isPublished: true }, "no")!, /reason/i);
  assert.equal(unpublishProblem({ isPublished: true }, "Contains wrong figures"), null);
});

test("catalogue roles include coordinators and exam officers", () => {
  assert.ok(CONTENT_ADMIN_ROLES.includes("PROGRAMME_COORDINATOR"));
  assert.ok(CONTENT_ADMIN_ROLES.includes("EXAMINATION_OFFICER"));
});
