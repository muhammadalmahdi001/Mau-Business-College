// A9 — student learning experience (STU). Pure-library tests; no database.
import test from "node:test";
import assert from "node:assert/strict";
import {
  courseScope,
  lessonProgressFor,
  programmeProgress,
  scopedCourseIds,
} from "../src/lib/student-course-scope.js";
import { bestStatusByUnit, pathInScope, pathProgress } from "../src/lib/learning-path-progress.js";
import { filterJournal, journalFull, JOURNAL_MAX_ENTRIES } from "../src/lib/study-journal-rules.js";
import { safeWebLink } from "../src/lib/web-link.js";

const course = (
  id: string,
  o: Partial<{ archivedAt: Date | null; isTemplate: boolean; publishedAt: Date | null }> = {},
) => ({
  id,
  title: `Course ${id}`,
  lmsEngine: "CUSTOM",
  archivedAt: null,
  isTemplate: false,
  publishedAt: new Date(),
  trainer: { fullName: "T" },
  ...o,
});
const enrol = (
  status: string,
  unitCourses: ReturnType<typeof course>[],
  own: ReturnType<typeof course> | null = null,
) => ({
  status,
  semester: "S1",
  unit: { title: "Unit", courses: unitCourses },
  course: own,
});

test("course scope hides draft, archived and template courses (STU001/002)", () => {
  const list = courseScope([
    enrol("in_progress", [
      course("a"),
      course("b", { publishedAt: null }),
      course("c", { archivedAt: new Date() }),
      course("d", { isTemplate: true }),
    ]),
  ]);
  assert.deepEqual(
    list.map((c) => c.courseId),
    ["a"],
  );
});

test("course-level enrolment wins over the unit's course list and withdrawn is ignored", () => {
  const list = courseScope([
    enrol("in_progress", [course("a"), course("x")], course("x")),
    enrol("withdrawn", [course("w")]),
  ]);
  assert.deepEqual(
    list.map((c) => c.courseId),
    ["x"],
  );
});

test("liveOnly keeps current work; finished courses stay in the full list (STU008)", () => {
  const e = [enrol("in_progress", [course("a")]), enrol("completed", [course("b")])];
  assert.deepEqual(scopedCourseIds(e, { liveOnly: true }), ["a"]);
  assert.deepEqual(scopedCourseIds(e), ["a", "b"]);
});

test("lesson progress ignores completions of lessons that are not published any more", () => {
  const rows = lessonProgressFor(
    [
      { courseId: "a", title: "A" },
      { courseId: "b", title: "B" },
    ],
    [
      { id: "l1", courseId: "a" },
      { id: "l2", courseId: "a" },
    ],
    ["l1", "gone"],
  );
  assert.deepEqual(
    rows.map((r) => [r.lessonsDone, r.lessonsTotal, r.percent]),
    [
      [1, 2, 50],
      [0, 0, 0],
    ],
  );
});

test("programme progress caps at the programme's own units", () => {
  assert.deepEqual(programmeProgress(["u1", "u2", "u3", "u4"], ["u1", "u1", "zz"]), {
    completed: 1,
    total: 4,
    percent: 25,
  });
  assert.equal(programmeProgress([], ["u1"]).percent, 0);
});

test("path status: a completed attempt is not hidden by a later withdrawn one (STU004)", () => {
  const m = bestStatusByUnit([
    { unitId: "u1", status: "completed" },
    { unitId: "u1", status: "withdrawn" },
    { unitId: "u2", status: "withdrawn" },
    { unitId: "u3", status: "failed" },
    { unitId: "u3", status: "in_progress" },
  ]);
  assert.equal(m.get("u1"), "completed");
  assert.equal(m.has("u2"), false);
  assert.equal(m.get("u3"), "in_progress");
});

test("path progress counts required steps and names the next one", () => {
  const steps = [
    { unitId: "u1", order: 1, isOptional: false },
    { unitId: "u2", order: 2, isOptional: true },
    { unitId: "u3", order: 3, isOptional: false },
    { unitId: "u4", order: 4, isOptional: false },
  ];
  const p = pathProgress(
    steps,
    bestStatusByUnit([
      { unitId: "u1", status: "completed" },
      { unitId: "u2", status: "completed" },
      { unitId: "u3", status: "in_progress" },
    ]),
  );
  assert.deepEqual(
    [p.completedRequired, p.totalRequired, p.completedOptional, p.percent, p.finished],
    [1, 3, 1, 33, false],
  );
  assert.deepEqual(p.next, { unitId: "u3", action: "continue" });
  const done = pathProgress(
    steps.slice(0, 1),
    bestStatusByUnit([{ unitId: "u1", status: "completed" }]),
  );
  assert.equal(done.finished, true);
  assert.equal(done.next, null);
});

test("learners open only their own programme's path; staff are unrestricted", () => {
  assert.equal(pathInScope("STUDENT", "p1", "p1"), true);
  assert.equal(pathInScope("STUDENT", "p2", "p1"), false);
  assert.equal(pathInScope("STUDENT", "p1", null), false);
  assert.equal(pathInScope("TRAINER", "p2", null), true);
});

test("journal search matches title or content, filters by unit, newest first (STU018)", () => {
  const d = (n: number) => new Date(2026, 9, n);
  const rows = [
    { title: "Cash flow", content: "notes", unitId: "u1", createdAt: d(1) },
    { title: "Misc", content: "Cash discount terms", unitId: "u2", createdAt: d(3) },
    { title: "Other", content: "none", unitId: "u1", createdAt: d(2) },
  ];
  assert.deepEqual(
    filterJournal(rows, "CASH").map((r) => r.title),
    ["Misc", "Cash flow"],
  );
  assert.deepEqual(
    filterJournal(rows, "", "u1").map((r) => r.title),
    ["Other", "Cash flow"],
  );
  assert.equal(journalFull(JOURNAL_MAX_ENTRIES - 1), false);
  assert.equal(journalFull(JOURNAL_MAX_ENTRIES), true);
});

test("portfolio links: only plain http(s) addresses (STU031)", () => {
  assert.equal(safeWebLink("https://example.com/work?x=1"), "https://example.com/work?x=1");
  assert.equal(safeWebLink("  http://example.com "), "http://example.com/");
  for (const bad of [
    "javascript:alert(1)",
    "data:text/html,<b>x</b>",
    "ftp://example.com",
    "https://user:pw@example.com",
    "example.com",
    "",
    "https://" + "a".repeat(2100),
  ])
    assert.equal(safeWebLink(bad), null, bad);
});

import { completionsToClear } from "../src/lib/lesson-sequence.js";
import { capped, shapeLearningExport } from "../src/lib/student-learning-export.js";

test("un-completing in an in-order course clears the lessons after it (STU007)", () => {
  const flat = ["l1", "l2", "l3", "l4"];
  assert.deepEqual(completionsToClear(flat, "l2", true), ["l2", "l3", "l4"]);
  assert.deepEqual(completionsToClear(flat, "l2", false), ["l2"]);
  assert.deepEqual(completionsToClear(flat, "zz", true), ["zz"]);
});

test("learning export: explicit fields, titles resolved, truncation flagged (STU050)", () => {
  const d = new Date("2026-10-01T10:00:00Z");
  const out = shapeLearningExport({
    notebook: [
      {
        title: "T",
        content: "C",
        sourceType: "manual",
        createdAt: d,
        unit: { code: "BUS101", title: "Intro" },
      },
    ],
    portfolio: [
      {
        title: "P",
        description: null,
        category: "project",
        linkUrl: "https://x.example",
        addedAt: d,
      },
    ],
    lessonNotes: [{ body: "n", createdAt: d, lesson: { title: "L1" } }],
    bookmarks: [{ createdAt: d, lesson: null }],
    lessonProgress: [{ completedAt: d, lesson: { title: "L1" } }],
    forumPosts: [],
    courseFeedback: [
      { type: "course", rating: 4, comment: null, createdAt: d, course: { title: "C1" } },
    ],
  }) as Record<string, unknown>;
  assert.deepEqual((out.studyJournal as { unit: string }[])[0].unit, "BUS101 Intro");
  assert.equal((out.lessonNotes as { lesson: string }[])[0].lesson, "L1");
  assert.deepEqual(out.truncatedLists, []);
  assert.deepEqual(Object.keys((out.studyJournal as object[])[0]), [
    "title",
    "content",
    "source",
    "unit",
    "savedAt",
  ]);
  const c = capped(
    Array.from({ length: 5 }, (_, i) => i),
    4,
  );
  assert.deepEqual([c.items.length, c.truncated], [4, true]);
});

import { distinctCount, ungradedCount } from "../src/lib/trainer-workload.js";
import { studentResultView } from "../src/lib/student-results.js";
import { isReleased } from "../src/lib/announcement-visibility.js";

test("ungraded work excludes drafts, marked work and withdrawn students (TRN001)", () => {
  const live = new Set(["u1", "u2"]);
  const n = ungradedCount(
    [
      { score: null, studentUserId: "u1" },
      { score: 5, studentUserId: "u1" },
      { score: null, isDraft: true, studentUserId: "u2" },
      { score: null, studentUserId: "gone" },
    ],
    live,
  );
  assert.equal(n, 1);
  assert.equal(distinctCount(["u1", "u2", "u1"]), 2);
});

test("student results never carry staff-only fields (STU024)", () => {
  const src = {
    id: "s1",
    score: 7,
    feedback: "ok",
    submittedAt: new Date(),
    gradedAt: null,
    gradedById: "staff",
    integrityFlag: true,
    similarityScore: 88,
    aiAssisted: true,
    assessment: { id: "a", title: "T", type: "QUIZ", totalMarks: 10, answerKeyReleaseAt: null },
  };
  const v = studentResultView(src as never) as unknown as Record<string, unknown>;
  for (const k of ["gradedById", "integrityFlag", "similarityScore", "aiAssisted"])
    assert.equal(k in v, false, k);
  assert.equal(v.status, "marked");
  const pending = studentResultView({ ...src, score: null, feedback: "draft note" } as never);
  assert.deepEqual(
    [pending.status, pending.score, pending.feedback],
    ["awaiting_marking", null, null],
  );
});

test("announcements: only released ones are visible (STU021)", () => {
  const now = new Date("2026-10-19T10:00:00Z");
  assert.equal(isReleased({ status: "SENT", scheduledAt: null }, now), true);
  assert.equal(
    isReleased({ status: "SENT", scheduledAt: new Date("2026-10-18T00:00:00Z") }, now),
    true,
  );
  assert.equal(
    isReleased({ status: "SCHEDULED", scheduledAt: new Date("2026-10-18T00:00:00Z") }, now),
    false,
  );
  assert.equal(isReleased({ status: "CANCELLED", scheduledAt: null }, now), false);
  assert.equal(
    isReleased({ status: "SENT", scheduledAt: new Date("2026-10-20T00:00:00Z") }, now),
    false,
  );
});

import { atRiskFlags, cohortStats, studentOnRoster } from "../src/lib/trainer-insights.js";

test("at-risk: percent-based drop, published overdue work, inactivity (TRN029)", () => {
  const now = new Date("2026-10-19T00:00:00Z");
  const st = [
    { studentId: "s1", userId: "u1", fullName: "A", lastLoginAt: new Date("2026-10-18T00:00:00Z") },
    { studentId: "s2", userId: "u2", fullName: "B", lastLoginAt: new Date("2026-09-01T00:00:00Z") },
  ];
  const flags = atRiskFlags(
    st,
    [
      {
        title: "A1",
        dueAt: new Date("2026-10-10T00:00:00Z"),
        status: "PUBLISHED",
        submittedBy: new Set(["u2"]),
      },
      {
        title: "Hidden",
        dueAt: new Date("2026-10-10T00:00:00Z"),
        status: "DRAFT",
        submittedBy: new Set(),
      },
    ],
    [
      { totalMarks: 20, scored: [{ userId: "u1", score: 18, at: new Date("2026-09-01") }] },
      { totalMarks: 100, scored: [{ userId: "u1", score: 60, at: new Date("2026-10-01") }] },
    ],
    now,
  );
  assert.deepEqual(flags.map((f) => `${f.studentId}:${f.signal}`).sort(), [
    "s1:missed_deadline",
    "s1:score_dropping",
    "s2:no_login",
  ]);
  assert.equal(flags.find((f) => f.signal === "score_dropping")!.detail, "90% → 60%");
});

test("cohort stats use the institution pass mark and handle empty assessments (TRN031)", () => {
  const r = cohortStats([
    { assessmentId: "a", title: "A", totalMarks: 10, scores: [4, 3, 9] },
    { assessmentId: "b", title: "B", totalMarks: 10, scores: [] },
  ]);
  assert.equal(r.passMark, 40);
  assert.deepEqual(
    [r.perAssessment[0].passRate, r.perAssessment[0].mean, r.perAssessment[1].mean],
    [66.7, 53.3, null],
  );
  assert.equal(cohortStats([]).cohortMean, null);
});

test("per-student view requires the student to be on the roster (TRN028)", () => {
  assert.equal(studentOnRoster(["s1", "s2"], "s2"), true);
  assert.equal(studentOnRoster(["s1"], "s9"), false);
});

import {
  cleanJoinLink,
  messageBodyProblem,
  messageVerdict,
  slotProblem,
} from "../src/lib/trainer-student-comms.js";

test("messages: learner<->trainer on a shared course only (TRN039)", () => {
  const v = (
    senderRole: string,
    recipientRole: string | null,
    sameCourse = true,
    sameUser = false,
  ) => messageVerdict({ senderRole, recipientRole, sameCourse, sameUser });
  assert.equal(v("STUDENT", "TRAINER").ok, true);
  assert.equal(v("TRAINER", "STUDENT").ok, true);
  assert.equal(v("STUDENT", "TRAINER", false).ok, false);
  assert.equal(v("STUDENT", "STUDENT").ok, false);
  assert.equal(v("STUDENT", "PRINCIPAL").ok, false);
  assert.equal(v("TRAINER", "STUDENT", false).ok, false);
  assert.equal(v("REGISTRAR", "STUDENT", false).ok, true);
  assert.deepEqual(
    [v("STUDENT", null).ok, (v("STUDENT", null) as { status: number }).status],
    [false, 404],
  );
  assert.equal(v("TRAINER", "TRAINER", false, true).ok, false);
  assert.equal(messageBodyProblem("   ") !== null, true);
  assert.equal(messageBodyProblem("x".repeat(4001)) !== null, true);
  assert.equal(messageBodyProblem("hello"), null);
});

test("office hours: times, length, overlap, link (TRN037)", () => {
  const ex = [{ dayOfWeek: 2, startTime: "10:00", endTime: "11:00" }];
  assert.equal(slotProblem({ dayOfWeek: 2, startTime: "11:00", endTime: "12:00" }, ex), null);
  assert.match(
    slotProblem({ dayOfWeek: 2, startTime: "10:30", endTime: "11:30" }, ex)!,
    /overlaps/,
  );
  assert.equal(slotProblem({ dayOfWeek: 3, startTime: "10:30", endTime: "11:30" }, ex), null);
  assert.match(
    slotProblem({ dayOfWeek: 1, startTime: "12:00", endTime: "11:00" }, [])!,
    /after it starts/,
  );
  assert.match(slotProblem({ dayOfWeek: 1, startTime: "25:00", endTime: "26:00" }, [])!, /24-hour/);
  assert.match(slotProblem({ dayOfWeek: 1, startTime: "08:00", endTime: "13:00" }, [])!, /4 hours/);
  assert.match(
    slotProblem({ dayOfWeek: 9, startTime: "08:00", endTime: "09:00" }, [])!,
    /day of the week/,
  );
  assert.equal(cleanJoinLink(""), undefined);
  assert.equal(cleanJoinLink("https://meet.example.com/x"), "https://meet.example.com/x");
  assert.equal(cleanJoinLink("javascript:alert(1)"), null);
});

import { engagementStats } from "../src/lib/trainer-insights.js";

test("engagement rates are over the live roster only (TRN031)", () => {
  const now = new Date("2026-10-19T00:00:00Z");
  const r = engagementStats({
    liveUserIds: ["a", "b", "c", "d"],
    completedUserIds: new Set(["a", "gone"]),
    lastLogin: new Map([
      ["a", new Date("2026-10-18T00:00:00Z")],
      ["b", new Date("2026-09-01T00:00:00Z")],
      ["gone", new Date("2026-10-18T00:00:00Z")],
    ]),
    publishedAssignments: [
      { submittedBy: new Set(["a", "b", "gone"]) },
      { submittedBy: new Set(["a"]) },
    ],
    now,
  });
  assert.deepEqual(
    [
      r.enrolledCount,
      r.completionRate,
      r.activeInLast14Days,
      r.activeRate,
      r.assignmentSubmissionRate,
    ],
    [4, 25, 1, 25, 37.5],
  );
  assert.equal(
    engagementStats({
      liveUserIds: [],
      completedUserIds: new Set(),
      lastLogin: new Map(),
      publishedAssignments: [],
      now,
    }).completionRate,
    null,
  );
});
