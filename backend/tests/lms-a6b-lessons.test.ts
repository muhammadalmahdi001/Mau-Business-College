// Batch A6b — CNT026/027 lesson order and navigation, CNT049 lesson analytics.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  orderedLessonIds,
  sequenceState,
  neighbours,
  isLocked,
  lockedStub,
} from "../src/lib/lesson-sequence.ts";
import { buildLessonStats, neverOpened } from "../src/lib/lesson-analytics.ts";

const modules = [
  {
    id: "m2",
    order: 2,
    lessons: [
      { id: "c", order: 1 },
      { id: "d", order: 2 },
    ],
  },
  {
    id: "m1",
    order: 1,
    lessons: [
      { id: "b", order: 2 },
      { id: "a", order: 1 },
    ],
  },
];

test("lessons are ordered by module then lesson order", () => {
  assert.deepEqual(orderedLessonIds(modules), ["a", "b", "c", "d"]);
  assert.deepEqual(orderedLessonIds([]), []);
});

test("sequencing off: nothing locked, continue points at the first unfinished lesson", () => {
  const flat = ["a", "b", "c", "d"];
  const s = sequenceState(flat, new Set(["a"]), false);
  assert.equal(s.locked.size, 0);
  assert.equal(s.nextId, "b");
  assert.equal(sequenceState(flat, new Set(flat), false).nextId, null);
});

test("sequencing on: everything after the first unfinished lesson is locked", () => {
  const flat = ["a", "b", "c", "d"];
  assert.deepEqual([...sequenceState(flat, new Set(), true).locked], ["b", "c", "d"]);
  assert.deepEqual([...sequenceState(flat, new Set(["a"]), true).locked], ["c", "d"]);
  assert.equal(sequenceState(flat, new Set(flat), true).locked.size, 0);
  // finishing a later lesson out of order (older data) does not unlock the gap
  assert.deepEqual([...sequenceState(flat, new Set(["a", "c"]), true).locked], ["c", "d"]);
  assert.equal(isLocked(flat, new Set(["a"]), true, "b"), false);
  assert.equal(isLocked(flat, new Set(["a"]), true, "c"), true);
  assert.equal(isLocked(flat, new Set(["a"]), false, "c"), false);
  assert.equal(isLocked(flat, new Set(), true, "unknown"), false);
});

test("previous and next neighbours", () => {
  const flat = ["a", "b", "c"];
  assert.deepEqual(neighbours(flat, "a"), { prevId: null, nextId: "b" });
  assert.deepEqual(neighbours(flat, "b"), { prevId: "a", nextId: "c" });
  assert.deepEqual(neighbours(flat, "c"), { prevId: "b", nextId: null });
  assert.deepEqual(neighbours(flat, "zzz"), { prevId: null, nextId: null });
});

test("a locked lesson reaches the learner without content, media or links", () => {
  const stub = lockedStub({
    id: "c",
    title: "Costing",
    contentBody: "secret",
    contentUrl: "https://x",
    blocks: [{ t: 1 }],
    mediaAssetId: "m",
    media: { url: "u" },
    mediaMap: { m: { url: "u" } },
    durationMins: 5,
  });
  assert.equal(stub.locked, true);
  assert.equal(stub.title, "Costing");
  assert.equal(stub.durationMins, 5);
  assert.equal(stub.contentBody, null);
  assert.equal(stub.contentUrl, null);
  assert.equal(stub.blocks, null);
  assert.equal(stub.mediaAssetId, null);
  assert.equal(stub.media, null);
  assert.deepEqual(stub.mediaMap, {});
});

const lessons = [
  { id: "l1", title: "Intro", moduleTitle: "M1", published: true },
  { id: "l2", title: "Costing", moduleTitle: "M1", published: true },
  { id: "l3", title: "Draft", moduleTitle: "M2", published: false },
];
const roster = { studentIds: new Set(["s1", "s2"]), userIds: new Set(["u1", "u2"]) };
const userByStudent = new Map([
  ["s1", "u1"],
  ["s2", "u2"],
]);

test("lesson analytics only counts the current roster, so completion cannot pass 100%", () => {
  const completions = [
    { lessonId: "l1", studentId: "s1" },
    { lessonId: "l1", studentId: "s2" },
    { lessonId: "l1", studentId: "withdrawn1" },
    { lessonId: "l1", studentId: "withdrawn2" },
  ];
  const views = [
    { lessonId: "l1", userId: "u1" },
    { lessonId: "l1", userId: "u1" },
    { lessonId: "l1", userId: "gone" },
  ];
  const [l1] = buildLessonStats(lessons, views, completions, [], roster, userByStudent);
  assert.equal(l1.completions, 2);
  assert.equal(l1.completionPercent, 100);
  assert.equal(l1.views, 2);
  assert.equal(l1.uniqueViewers, 1);
});

test("lesson analytics: finish rate, average minutes, unknown values", () => {
  const stats = buildLessonStats(
    lessons,
    [
      { lessonId: "l2", userId: "u1" },
      { lessonId: "l2", userId: "u2" },
    ],
    [{ lessonId: "l2", studentId: "s1" }],
    [
      { lessonId: "l2", studentId: "s1", seconds: 600 },
      { lessonId: "l2", studentId: "s2", seconds: 300 },
      { lessonId: "l2", studentId: "outsider", seconds: 9999 },
    ],
    roster,
    userByStudent,
  );
  const l2 = stats.find((s) => s.lessonId === "l2")!;
  assert.equal(l2.completionPercent, 50);
  assert.equal(l2.finishRatePercent, 50);
  assert.equal(l2.avgMinutes, 7.5);
  const l1 = stats.find((s) => s.lessonId === "l1")!;
  assert.equal(l1.avgMinutes, null);
  assert.equal(l1.finishRatePercent, null);
  assert.equal(
    buildLessonStats(
      lessons,
      [],
      [],
      [],
      { studentIds: new Set(), userIds: new Set() },
      new Map(),
    )[0].completionPercent,
    null,
  );
});

test("a learner who finished a lesson counts as having opened it", () => {
  const [l1] = buildLessonStats(
    lessons,
    [],
    [{ lessonId: "l1", studentId: "s1" }],
    [],
    roster,
    userByStudent,
  );
  assert.equal(l1.finishRatePercent, 100);
});

test("never opened lists published lessons with no views or completions only", () => {
  const stats = buildLessonStats(
    lessons,
    [{ lessonId: "l1", userId: "u1" }],
    [],
    [],
    roster,
    userByStudent,
  );
  assert.deepEqual(neverOpened(stats), [{ lessonId: "l2", title: "Costing" }]);
});
