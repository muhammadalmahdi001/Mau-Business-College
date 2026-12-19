import test from "node:test";
import assert from "node:assert/strict";
import {
  buildTimeline,
  historyCounts,
  historyCursor,
  historyKind,
  historyLimit,
  type LearningEvent,
} from "../src/lib/learning-history-rules.js";

const ev = (kind: LearningEvent["kind"], day: number): LearningEvent => ({
  kind,
  title: `${kind}${day}`,
  detail: null,
  at: new Date(Date.UTC(2026, 0, day)),
});

test("STU009: newest first, filtered by kind, paged by cursor", () => {
  const all = [ev("lesson", 1), ev("assignment", 5), ev("lesson", 9), ev("badge", 3)];
  const first = buildTimeline(all, { limit: 2 });
  assert.deepEqual(
    first.events.map((e) => e.title),
    ["lesson9", "assignment5"],
  );
  assert.ok(first.nextBefore);
  const second = buildTimeline(all, { limit: 2, before: new Date(first.nextBefore!) });
  assert.deepEqual(
    second.events.map((e) => e.title),
    ["badge3", "lesson1"],
  );
  assert.equal(second.nextBefore, null);
  assert.equal(buildTimeline(all, { kind: "lesson" }).events.length, 2);
});
test("STU009: query input is clamped, never trusted", () => {
  assert.equal(historyLimit("abc"), 30);
  assert.equal(historyLimit(5000), 100);
  assert.equal(historyLimit(0), 30);
  assert.equal(historyKind("lesson"), "lesson");
  assert.equal(historyKind("score"), null);
  assert.equal(historyCursor("not a date"), null);
});
test("ANA041: counts per kind, and an event carries no score field", () => {
  const all = [ev("lesson", 1), ev("lesson", 2), ev("assessment", 3)];
  assert.equal(historyCounts(all).lesson, 2);
  assert.equal(historyCounts(all).badge, 0);
  assert.equal("score" in ev("assessment", 1), false);
});
