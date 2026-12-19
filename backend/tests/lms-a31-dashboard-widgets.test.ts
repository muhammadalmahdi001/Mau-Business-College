import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/dashboard-widgets-rules.ts";
const now = new Date("2026-10-26T10:00:00Z");
const d = (days: number, h = 0) => new Date(now.getTime() + days * 86_400_000 + h * 3_600_000);

test("DASH015: upcoming live classes drop ended/cancelled and sort soonest first", () => {
  const r = R.upcomingLive(
    [
      {
        id: "a",
        title: "A",
        courseTitle: "C",
        scheduledAt: d(2),
        durationMinutes: 60,
        status: "SCHEDULED",
      },
      {
        id: "b",
        title: "B",
        courseTitle: "C",
        scheduledAt: d(0, -5),
        durationMinutes: 60,
        status: "SCHEDULED",
      },
      {
        id: "c",
        title: "C",
        courseTitle: "C",
        scheduledAt: d(1),
        durationMinutes: 60,
        status: "CANCELLED",
      },
      {
        id: "l",
        title: "L",
        courseTitle: "C",
        scheduledAt: d(0, -1),
        durationMinutes: 30,
        status: "LIVE",
      },
    ],
    now,
  );
  assert.deepEqual(
    r.map((x) => x.id),
    ["l", "a"],
  );
  assert.equal(r[0].isLive, true);
});
test("DASH016: announcements are recent, sent, urgent first, unread flagged", () => {
  const r = R.recentAnnouncements(
    [
      {
        id: "1",
        title: "n",
        courseTitle: "C",
        importance: "normal",
        sentAt: d(-1),
        status: "SENT",
      },
      {
        id: "2",
        title: "u",
        courseTitle: "C",
        importance: "urgent",
        sentAt: d(-3),
        status: "SENT",
      },
      {
        id: "3",
        title: "old",
        courseTitle: "C",
        importance: "urgent",
        sentAt: d(-30),
        status: "SENT",
      },
      {
        id: "4",
        title: "sched",
        courseTitle: "C",
        importance: "high",
        sentAt: null,
        status: "SCHEDULED",
      },
    ],
    new Set(["1"]),
    now,
  );
  assert.deepEqual(
    r.map((x) => x.id),
    ["2", "1"],
  );
  assert.equal(r[1].unread, false);
  assert.equal(r[0].unread, true);
});
test("DASH017/018: pending grading ages; feedback needs text inside the window", () => {
  const subs = [
    {
      id: "s1",
      title: "A",
      submittedAt: d(-4),
      graded: false,
      feedback: null,
      gradedAt: null,
      isDraft: false,
    },
    {
      id: "s2",
      title: "B",
      submittedAt: d(-4),
      graded: false,
      feedback: null,
      gradedAt: null,
      isDraft: true,
    },
    {
      id: "s3",
      title: "C",
      submittedAt: d(-9),
      graded: true,
      feedback: "Good analysis",
      gradedAt: d(-2),
      isDraft: false,
    },
    {
      id: "s4",
      title: "D",
      submittedAt: d(-60),
      graded: true,
      feedback: "Old",
      gradedAt: d(-50),
      isDraft: false,
    },
    {
      id: "s5",
      title: "E",
      submittedAt: d(-5),
      graded: true,
      feedback: "  ",
      gradedAt: d(-1),
      isDraft: false,
    },
  ];
  const g = R.pendingGradingWithAge(subs, now);
  assert.equal(g.length, 1);
  assert.equal(g[0].waitingDays, 4);
  assert.deepEqual(
    R.recentFeedback(subs, now).map((x) => x.id),
    ["s3"],
  );
});
test("DASH019: attendance ignores excused and flags low courses", () => {
  const rows = [
    { courseTitle: "A", status: "PRESENT", at: d(-1) },
    { courseTitle: "A", status: "ABSENT", at: d(-2) },
    { courseTitle: "A", status: "EXCUSED", at: d(-3) },
    { courseTitle: "B", status: "LATE", at: d(-1) },
    { courseTitle: "B", status: "PRESENT", at: d(-90) },
  ];
  const s = R.attendanceSummary(rows, now);
  assert.equal(s.courses.find((c) => c.courseTitle === "A")!.percent, 50);
  assert.deepEqual(s.atRisk, ["A"]);
  assert.equal(s.overallPercent, 67);
  assert.equal(R.attendanceSummary([], now).overallPercent, null);
});
test("DASH020: competency completion", () => {
  assert.deepEqual(
    R.competencySummary(4, [
      { level: "competent" },
      { level: "developing" },
      { level: "advanced" },
    ]),
    { total: 4, achieved: 2, developing: 1, percent: 50 },
  );
  assert.equal(R.competencySummary(0, []).percent, 0);
});
test("DASH025/026: deadlines window and outstanding activities", () => {
  const dl = R.deadlines(
    [
      { kind: "assignment", id: "x", title: "X", at: d(3) },
      { kind: "live", id: "y", title: "Y", at: d(40) },
      { kind: "assignment", id: "z", title: "Z", at: d(-0.5) },
    ],
    now,
  );
  assert.deepEqual(
    dl.map((x) => x.id),
    ["z", "x"],
  );
  assert.equal(dl[0].overdue, true);
  const o = R.outstanding(
    [
      { id: "1", title: "a", courseTitle: "C", dueAt: d(2) },
      { id: "2", title: "b", courseTitle: "C", dueAt: d(-2) },
      { id: "3", title: "c", courseTitle: "C", dueAt: d(1) },
    ],
    new Set(["3"]),
    now,
  );
  assert.deepEqual(
    o.map((x) => x.id),
    ["2", "1"],
  );
});
test("DASH021/023/024: shortcuts, saved items and next-lesson recommendations", () => {
  assert.ok(R.resourceShortcuts(true).some((s) => s.to === "/student/courses"));
  assert.ok(!R.resourceShortcuts(false).some((s) => s.to === "/student/courses"));
  assert.equal(
    R.savedItems(
      Array.from({ length: 20 }, (_, i) => ({
        lessonId: String(i),
        title: "t",
        courseId: "c",
        courseTitle: "C",
      })),
    ).length,
    8,
  );
  const ls = [
    { id: "l2", title: "Two", courseId: "c1", courseTitle: "C1", moduleOrder: 1, order: 2 },
    { id: "l1", title: "One", courseId: "c1", courseTitle: "C1", moduleOrder: 1, order: 1 },
    { id: "m1", title: "M", courseId: "c2", courseTitle: "C2", moduleOrder: 1, order: 1 },
  ];
  assert.deepEqual(
    R.recommendedNext(ls, new Set(["l1"])).map((x) => x.lessonId),
    ["l2", "m1"],
  );
  assert.deepEqual(R.recommendedNext(ls, new Set(["l1", "l2", "m1"])), []);
});
test("DASH029: display preferences validate and merge", () => {
  assert.match(R.checkPrefs({ hidden: ["nope"] })!, /Unknown/);
  assert.match(R.checkPrefs({ hidden: [...R.WIDGET_KEYS] })!, /at least one/);
  assert.match(R.checkPrefs({ density: "tiny" })!, /Density/);
  assert.match(R.checkPrefs({ textScale: "huge" })!, /Text size/);
  assert.equal(R.checkPrefs({ hidden: ["live"], density: "compact", textScale: "large" }), null);
  assert.deepEqual(R.mergePrefs({ hidden: ["live"] }, { density: "compact" }), {
    hidden: ["live"],
    density: "compact",
    textScale: "normal",
  });
});
