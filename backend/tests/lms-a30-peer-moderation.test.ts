import test from "node:test";
import assert from "node:assert/strict";
import {
  editProblem,
  flagProblem,
  moderationProblem,
} from "../src/lib/peer-review-moderation-rules.ts";

const now = new Date("2026-10-27T12:00:00Z");
const fresh = {
  reviewerUserId: "r1",
  createdAt: new Date("2026-10-27T08:00:00Z"),
  hidden: false,
  flaggedAt: null,
};
test("COL024: reviewers edit their own review within 24h, unless reported or hidden", () => {
  assert.equal(editProblem(fresh, "r1", "better comment", now), null);
  assert.match(editProblem(fresh, "x", "better comment", now)!, /wrote/);
  assert.match(
    editProblem(
      { ...fresh, createdAt: new Date("2026-10-25T00:00:00Z") },
      "r1",
      "better comment",
      now,
    )!,
    /24 hours/,
  );
  assert.match(editProblem({ ...fresh, flaggedAt: now }, "r1", "better comment", now)!, /reported/);
  assert.match(editProblem({ ...fresh, hidden: true }, "r1", "better comment", now)!, /hidden/);
  assert.match(editProblem(fresh, "r1", "ab", now)!, /3 characters/);
});
test("COL024: only the author reports, once, with a reason", () => {
  const r = { authorUserId: "a1", hidden: false, flaggedAt: null };
  assert.equal(flagProblem(r, "a1", "this is abusive towards me"), null);
  assert.match(flagProblem(r, "z", "this is abusive towards me")!, /author/);
  assert.match(
    flagProblem({ ...r, flaggedAt: now }, "a1", "this is abusive towards me")!,
    /already/,
  );
  assert.match(flagProblem(r, "a1", "bad")!, /10 characters/);
});
test("COL024: moderation needs a reported review and a note", () => {
  assert.match(moderationProblem({ flaggedAt: null }, "okay then")!, /reported/);
  assert.match(moderationProblem({ flaggedAt: now }, "no")!, /note/);
  assert.equal(moderationProblem({ flaggedAt: now }, "Abusive, hidden."), null);
});
