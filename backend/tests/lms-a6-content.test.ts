// Batch A6 — lesson authoring services: publication/schedule, QA decisions, restore, completion gate, duplication, link extraction.
import { test } from "node:test";
import assert from "node:assert/strict";
import { publicationPatch, scheduleProblem } from "../src/lib/lesson-publication.ts";
import { planApproval, planRejection, decisionNotice } from "../src/lib/lesson-approval.ts";
import { prepareRestore, mediaIdsInSnapshot } from "../src/lib/lesson-restore.ts";
import { decideSync, isCompletable } from "../src/lib/lesson-completion.ts";
import { buildLessonCopy } from "../src/lib/lesson-copy.ts";
import { extractLessonLinks, summariseLinkCheck } from "../src/lib/lesson-links.ts";

const future = new Date(Date.now() + 86_400_000);

test("publication: an explicit publish/unpublish ends a stale schedule so the sweeper cannot revive the lesson", () => {
  assert.deepEqual(publicationPatch({ isPublished: false, publishAt: future }, true), {
    isPublished: true,
    publishAt: null,
  });
  assert.deepEqual(publicationPatch({ isPublished: true, publishAt: future }, false), {
    isPublished: false,
    publishAt: null,
  }); // the reported bug
  assert.deepEqual(publicationPatch({ isPublished: false, publishAt: null }, true), {
    isPublished: true,
  });
  assert.deepEqual(publicationPatch({ isPublished: true, publishAt: null }, true), {});
  assert.deepEqual(publicationPatch({ isPublished: false, publishAt: future }, undefined), {}); // a plain content save keeps the schedule
  assert.deepEqual(publicationPatch({ isPublished: false, publishAt: future }, false), {}); // the builder re-sends isPublished on every save: a plain save of a scheduled draft keeps its schedule
});

test("schedule: future only, drafts only, within a year; cancelling always works", () => {
  const now = new Date("2026-10-16T10:00:00Z");
  assert.equal(scheduleProblem(null, { isPublished: true }, now), null);
  assert.match(
    scheduleProblem(new Date("2026-10-17T10:00:00Z"), { isPublished: true }, now)!,
    /already published/,
  );
  assert.match(
    scheduleProblem(new Date("2026-10-16T09:00:00Z"), { isPublished: false }, now)!,
    /future/,
  );
  assert.match(
    scheduleProblem(new Date("2028-01-01T00:00:00Z"), { isPublished: false }, now)!,
    /within the next year/,
  );
  assert.equal(
    scheduleProblem(new Date("2026-11-01T00:00:00Z"), { isPublished: false }, now),
    null,
  );
});

test("QA decisions only apply to lessons waiting for review; a never-approved rejection withdraws instead of publishing", () => {
  const pending = { approvalStatus: "pending_review", isPublished: true };
  const approved = { approvalStatus: "approved", isPublished: true };
  assert.equal(planApproval(pending).kind, "approve");
  assert.equal(planApproval(approved).kind, "refuse");
  assert.equal(planRejection(approved, true).kind, "refuse"); // used to roll an approved lesson back to an older snapshot
  assert.equal(planRejection(pending, true).kind, "revert");
  assert.equal(planRejection(pending, false).kind, "withdraw"); // used to mark the rejected edit approved
  const n = decisionNotice("rejected", "Ledgers", "Accounting", "  Needs sources  ");
  assert.match(n.body, /rejected/);
  assert.match(n.body, /Reason: Needs sources/);
  assert.match(decisionNotice("approved", "Ledgers", "Accounting").body, /now live/);
});

test("restore: references to deleted files are dropped and reported, external URLs survive", () => {
  const snap = {
    contentBody: "x",
    contentUrl: null,
    mediaAssetId: "gone",
    blocks: [
      { id: "a", type: "text", markdown: "hello" },
      { id: "b", type: "image", mediaAssetId: "gone", alt: "" },
      { id: "c", type: "image", mediaAssetId: "here", alt: "" },
      { id: "d", type: "video", mediaAssetId: "gone", url: "https://example.org/v.mp4" },
    ],
  };
  assert.deepEqual(mediaIdsInSnapshot(snap).sort(), ["gone", "here"]);
  const r = prepareRestore(snap, new Set(["here"]));
  assert.equal(r.mediaAssetId, null);
  assert.deepEqual(
    r.blocks!.map((b) => b.id),
    ["a", "c", "d"],
  );
  assert.equal((r.blocks![2] as { mediaAssetId?: string }).mediaAssetId, undefined);
  assert.equal(r.warnings.length, 2);
  const clean = prepareRestore(
    { contentBody: "y", contentUrl: null, blocks: null, mediaAssetId: null },
    new Set(),
  );
  assert.deepEqual(clean.warnings, []);
  assert.equal(clean.blocks, null);
});

test("completion: only visible lessons in enrolled courses can be marked complete", () => {
  assert.equal(isCompletable({ isPublished: true, approvalStatus: "approved" }), true);
  assert.equal(isCompletable({ isPublished: true, approvalStatus: "pending_review" }), true);
  assert.equal(isCompletable({ isPublished: false, approvalStatus: "approved" }), false);
  assert.equal(isCompletable({ isPublished: true, approvalStatus: "rejected" }), false);
  const lessons = [
    { id: "l1", isPublished: true, approvalStatus: "approved", courseId: "c1" },
    { id: "l2", isPublished: false, approvalStatus: "approved", courseId: "c1" },
    { id: "l3", isPublished: true, approvalStatus: "approved", courseId: "c2" },
  ];
  const d = decideSync(
    [
      { lessonId: "l1", action: "complete" },
      { lessonId: "l2", action: "complete" },
      { lessonId: "l2", action: "incomplete" },
      { lessonId: "l3", action: "complete" },
      { lessonId: "zz", action: "complete" },
    ],
    lessons,
    new Set(["c1"]),
  );
  assert.deepEqual(
    d.map((x) => x.allowed),
    [true, false, true, false, false],
  );
  assert.match(d[3].reason!, /not enrolled/);
});

test("duplicate: keeps tags, category and offline flag; refuses SCORM", () => {
  const src = {
    title: "Intro",
    contentType: "reading",
    contentUrl: null,
    contentBody: "b",
    blocks: [{ id: "a", type: "divider" }],
    mediaAssetId: "m1",
    durationMins: 5,
    outcomesCovered: ["LO1"],
    tags: ["x"],
    category: "Theory",
    offlineAvailable: true,
  };
  const r = buildLessonCopy(src);
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.data.title, "Intro (copy)");
    assert.deepEqual(r.data.tags, ["x"]);
    assert.equal(r.data.category, "Theory");
    assert.equal(r.data.offlineAvailable, true);
    assert.notEqual(r.data.tags, src.tags);
  }
  const s = buildLessonCopy({ ...src, contentType: "scorm" });
  assert.ok(!s.ok);
  assert.equal(buildLessonCopy({ ...src, title: "x".repeat(300) }).ok && true, true);
});

test("links: collects external links from lesson url, link blocks, external media and markdown; skips uploaded files and duplicates", () => {
  const found = extractLessonLinks([
    {
      lessonId: "L1",
      title: "One",
      contentUrl: "https://a.example/page",
      contentBody: null,
      blocks: [
        { id: "1", type: "link", url: "https://b.example", label: "B" },
        { id: "2", type: "image", mediaAssetId: "m", alt: "" },
        { id: "3", type: "video", url: "https://c.example/v" },
        {
          id: "4",
          type: "text",
          markdown: "see [docs](https://d.example/x) and [again](https://b.example)",
        },
        { id: "5", type: "link", url: "https://b.example", label: "dup" },
      ],
    },
    {
      lessonId: "L2",
      title: "Two",
      contentUrl: "ftp://nope",
      contentBody: "read [this](https://e.example)",
      blocks: null,
    },
  ]);
  assert.deepEqual(
    found.map((f) => f.url),
    [
      "https://a.example/page",
      "https://b.example",
      "https://c.example/v",
      "https://d.example/x",
      "https://e.example",
    ],
  );
  assert.equal(found[0].where, "Lesson link");
  assert.equal(found[2].where, "Block 3 (video)");
  const sum = summariseLinkCheck(
    [
      { ...found[0], ok: true },
      { ...found[1], ok: false, status: 404 },
    ],
    5,
  );
  assert.equal(sum.brokenCount, 1);
  assert.equal(sum.skipped, 3);
  assert.equal(sum.broken[0].status, 404);
});

import {
  semesterProblem,
  durationProblem,
  normaliseUnitCode,
  approvalRoutingProblem,
} from "../src/lib/curriculum-rules.ts";

test("curriculum: semester and duration stay consistent; codes are normalised; approval can't be stacked", () => {
  assert.equal(semesterProblem(4, 4), null);
  assert.match(semesterProblem(5, 4)!, /runs for 4 semesters/);
  assert.match(semesterProblem(0, 4)!, /1 or higher/);
  assert.equal(durationProblem(4, [1, 2, 4]), null);
  assert.match(durationProblem(3, [1, 4])!, /semester 4/);
  assert.equal(durationProblem(1, []), null);
  assert.equal(normaliseUnitCode("  mmen  420 "), "MMEN 420");
  assert.equal(
    approvalRoutingProblem({ approvalStatus: "pending", instances: [{ status: "rejected" }] }),
    null,
  );
  assert.match(
    approvalRoutingProblem({ approvalStatus: "pending", instances: [{ status: "in_progress" }] })!
      .message,
    /already in progress/,
  );
  assert.match(
    approvalRoutingProblem({ approvalStatus: "accredited", instances: [] })!.message,
    /already accredited/,
  );
});
