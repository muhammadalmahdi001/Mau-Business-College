import test from "node:test";
import assert from "node:assert/strict";
import * as A from "../src/lib/a33-assignment-rules.js";
// A45 TST010 — assignment submission: attachments, late requests, draft saving, media.
test("attachments: kinds, counts, links and size", () => {
  assert.equal(
    A.attachmentProblem({ kind: "file", name: "brief.pdf", ref: "asset1", sizeBytes: 1000 }, 0),
    null,
  );
  assert.match(
    A.attachmentProblem({ kind: "zip", name: "x", ref: "y", sizeBytes: 1 }, 0)!,
    /file or a link/,
  );
  assert.match(
    A.attachmentProblem({ kind: "file", name: "x", ref: "y", sizeBytes: 1 }, 10)!,
    /at most 10/,
  );
  assert.match(
    A.attachmentProblem({ kind: "link", name: "x", ref: "ftp://nope", sizeBytes: null }, 0)!,
    /http/,
  );
  assert.match(
    A.attachmentProblem({ kind: "file", name: "x", ref: "y", sizeBytes: 60 * 1048576 }, 0)!,
    /50 MB/,
  );
});
test("late tiers: the trainer decides up to seven days, the registrar beyond", () => {
  assert.equal(A.lateTier(3), "TRAINER");
  assert.equal(A.lateTier(7), "TRAINER");
  assert.equal(A.lateTier(8), "REGISTRAR");
});
test("days late rounds up and is at least one", () => {
  const lim = new Date("2027-01-01T00:00:00Z");
  assert.equal(A.daysLateOf(lim, new Date("2027-01-01T05:00:00Z")), 1);
  assert.equal(A.daysLateOf(lim, new Date("2027-01-03T05:00:00Z")), 3);
});
test("a late grant lasts 48 hours by default", () => {
  const n = new Date("2027-01-01T00:00:00Z");
  assert.equal(A.lateGrantUntil(n).toISOString(), "2027-01-03T00:00:00.000Z");
});
test("a draft has size limits and refuses a stale revision", () => {
  assert.match(
    A.draftSaveProblem({
      text: "x".repeat(200_001),
      fileCount: 0,
      expectedRevision: 1,
      currentRevision: 1,
    })!,
    /too long/,
  );
  assert.match(
    A.draftSaveProblem({
      text: "x",
      fileCount: 21,
      expectedRevision: null,
      currentRevision: null,
    })!,
    /Too many/,
  );
  assert.equal(
    A.draftSaveProblem({ text: "hello", fileCount: 0, expectedRevision: 1, currentRevision: 1 }),
    null,
  );
  assert.ok(
    A.draftSaveProblem({ text: "hello", fileCount: 0, expectedRevision: 1, currentRevision: 2 }),
  );
});
test("media limits are fixed and only allowed mime types pass", () => {
  assert.equal(A.MEDIA_LIMITS.audio.seconds, 900);
  assert.ok(A.VIDEO_MIMES.includes("video/mp4"));
  assert.ok(!A.AUDIO_MIMES.includes("application/x-msdownload"));
  assert.equal(A.assignmentAllowsMedia("audio", { allowFiles: false, allowedKinds: [] }), false);
  assert.equal(A.assignmentAllowsMedia("audio", { allowFiles: true, allowedKinds: [] }), true);
});
