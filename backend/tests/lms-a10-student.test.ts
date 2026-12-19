// A10 — student assessment scope, exam calendar, lesson tools, accessibility rules. Pure-library tests; no database.
import test from "node:test";
import assert from "node:assert/strict";
import {
  assessmentsForCourses,
  buildExamCalendar,
  dedupeById,
  timetableForCourses,
  type CalendarAssessment,
} from "../src/lib/student-assessment-scope.js";
import {
  LESSON_GONE,
  canServeAttachment,
  learnerLessonTitle,
  mergeActivity,
  type ActivityEvent,
} from "../src/lib/student-lesson-tools.js";
import { DEFAULT_PREFS, validatePrefsPatch } from "../src/lib/accessibility-prefs.js";

const H = 3_600_000;
const NOW = new Date("2026-10-19T09:00:00Z");
const at = (h: number) => new Date(NOW.getTime() + h * H);
const asm = (id: string, o: Partial<CalendarAssessment> = {}): CalendarAssessment => ({
  id,
  title: `A ${id}`,
  type: "EXAM",
  courseId: "c1",
  courseTitle: "Course 1",
  unitTitle: "Unit 1",
  scheduledAt: null,
  durationMinutes: null,
  ...o,
});

test("assessments of courses the student cannot open are dropped, drafts too, duplicates once (STU013)", () => {
  const rows = [
    asm("a", { courseId: "c1" }),
    asm("b", { courseId: "gone" }),
    asm("c", { courseId: "c1", isDraft: true }),
    asm("a", { courseId: "c1" }),
  ];
  assert.deepEqual(
    assessmentsForCourses(rows, ["c1"]).map((r) => r.id),
    ["a"],
  );
  assert.equal(dedupeById([{ id: "x" }, { id: "x" }]).length, 1);
});

test("assessments are ordered soonest first with undated ones last", () => {
  const rows = [
    asm("late", { scheduledAt: at(48), durationMinutes: 60 }),
    asm("none"),
    asm("soon", { scheduledAt: at(2), durationMinutes: 60 }),
  ];
  assert.deepEqual(
    assessmentsForCourses(rows, ["c1"]).map((r) => r.id),
    ["soon", "late", "none"],
  );
});

test("exam calendar: status, countdown, ordering, undated and old entries (STU013)", () => {
  const rows = [
    asm("up", { scheduledAt: at(30), durationMinutes: 120 }),
    asm("now", { scheduledAt: at(-1), durationMinutes: 180 }),
    asm("missed", { scheduledAt: at(-10), durationMinutes: 60 }),
    asm("sat", { scheduledAt: at(-12), durationMinutes: 60 }),
    asm("ancient", { scheduledAt: at(-24 * 90), durationMinutes: 60 }),
    asm("undated"),
  ];
  const cal = buildExamCalendar(rows, new Set(["sat"]), NOW);
  assert.deepEqual(
    cal.map((e) => [e.assessmentId, e.status]),
    [
      ["now", "open"],
      ["up", "upcoming"],
      ["missed", "closed"],
      ["sat", "done"],
    ],
  );
  assert.equal(cal.find((e) => e.assessmentId === "up")!.daysUntil, 2);
  assert.equal(cal.find((e) => e.assessmentId === "now")!.daysUntil, null);
});

test("a formative quiz with only a closing date still appears, using the close as its end", () => {
  const cal = buildExamCalendar(
    [asm("q", { type: "FORMATIVE_QUIZ", closesAt: at(5) })],
    new Set(),
    NOW,
  );
  assert.equal(cal.length, 1);
  assert.equal(cal[0].status, "open");
});

test("timetable keeps only courses in scope, once each", () => {
  const rows = [
    { id: "1", courseId: "c1" },
    { id: "2", courseId: "old" },
    { id: "1", courseId: "c1" },
  ];
  assert.deepEqual(
    timetableForCourses(rows, ["c1"]).map((r) => r.id),
    ["1"],
  );
});

test("a hidden lesson does not leak its title through notes or history (STU017/044)", () => {
  assert.equal(
    learnerLessonTitle({ id: "l", title: "Secret exam answers", isPublished: false }),
    LESSON_GONE,
  );
  assert.equal(
    learnerLessonTitle({
      id: "l",
      title: "Rejected",
      isPublished: true,
      approvalStatus: "rejected",
    }),
    LESSON_GONE,
  );
  assert.equal(learnerLessonTitle(undefined), LESSON_GONE);
  assert.equal(
    learnerLessonTitle({ id: "l", title: "Intro", isPublished: true, approvalStatus: "approved" }),
    "Intro",
  );
});

test("activity feed: newest first, repeated views collapse, real work is not pushed out", () => {
  const ev = (type: ActivityEvent["type"], label: string, h: number): ActivityEvent => ({
    type,
    label,
    at: at(h),
  });
  const feed = [
    ev("LESSON_VIEWED", "L1", -0.1),
    ev("LESSON_VIEWED", "L1", -0.2),
    ev("LESSON_VIEWED", "L1", -0.3),
    ev("ASSIGNMENT_SUBMITTED", "Essay", -5),
    ev("LESSON_VIEWED", "L1", -9),
  ];
  const out = mergeActivity(feed);
  assert.deepEqual(
    out.map((e) => e.type),
    ["LESSON_VIEWED", "ASSIGNMENT_SUBMITTED", "LESSON_VIEWED"],
  );
  assert.equal(mergeActivity(feed, { limit: 2 }).length, 2);
});

test("attachments: staff-only, view-only and deleted files are refused with the right status (STU020)", () => {
  assert.equal(
    canServeAttachment({ downloadable: true, audience: "STAFF" }, false, true).status,
    404,
  );
  assert.equal(
    canServeAttachment({ downloadable: false, audience: "ENROLLED" }, false, true).status,
    403,
  );
  assert.equal(
    canServeAttachment({ downloadable: true, audience: "ENROLLED" }, false, false).status,
    410,
  );
  assert.equal(
    canServeAttachment({ downloadable: false, audience: "ENROLLED" }, true, true).ok,
    true,
  );
  assert.equal(
    canServeAttachment({ downloadable: true, audience: "ENROLLED" }, false, true).ok,
    true,
  );
});

test("accessibility preferences: strict validation, partial updates (STU039/041)", () => {
  assert.deepEqual(validatePrefsPatch({ fontSize: 18, lowBandwidthMode: true }), {
    ok: true,
    data: { fontSize: 18, lowBandwidthMode: true },
  });
  assert.deepEqual(validatePrefsPatch({}), { ok: true, data: {} });
  assert.equal(validatePrefsPatch({ fontSize: "18" }).ok, false);
  assert.equal(validatePrefsPatch({ fontSize: 17 }).ok, false);
  assert.equal(validatePrefsPatch({ lineHeight: 3 }).ok, false);
  assert.equal(validatePrefsPatch({ contrastMode: "neon" }).ok, false);
  assert.equal(validatePrefsPatch({ reducedMotion: "yes" }).ok, false);
  assert.equal(validatePrefsPatch({ reducedMotion: false }).ok, true); // false is a real choice, not "missing"
  assert.equal(validatePrefsPatch(null).ok, false);
  assert.equal(validatePrefsPatch([1]).ok, false);
  const r = validatePrefsPatch({ isAdmin: true, userId: "x" });
  assert.deepEqual(r, { ok: true, data: {} }); // unknown keys are never read
  assert.equal(DEFAULT_PREFS.fontSize, 16);
});

import {
  MAX_OPEN_TICKETS,
  composeTicket,
  splitSubject,
  studentPriority,
  studentTicketView,
  tooManyOpen,
} from "../src/lib/learning-support.js";

test("support ticket: category prefix round-trips and the course is named in the body (STU027)", () => {
  const t = composeTicket({
    category: "learning_support",
    subject: "  Stuck on unit 3 ",
    body: " help ",
    courseTitle: "Costing",
  });
  assert.equal(t.subject, "[Learning support] Stuck on unit 3");
  assert.equal(t.body, "Course: Costing\n\nhelp");
  assert.deepEqual(splitSubject(t.subject), {
    category: "learning_support",
    subject: "Stuck on unit 3",
  });
  assert.deepEqual(splitSubject("Old ticket with no prefix"), {
    category: "other",
    subject: "Old ticket with no prefix",
  });
  assert.equal(composeTicket({ subject: "x".repeat(200), body: "b" }).subject.length, 200);
});

test("support ticket: students cannot self-assign urgent; view hides internal fields and offers rating once resolved", () => {
  assert.equal(studentPriority("urgent"), "high");
  assert.equal(studentPriority(undefined), "normal");
  const row = {
    id: "t",
    subject: "[Technical problem] Login",
    status: "resolved",
    priority: "high",
    createdAt: NOW,
    resolvedAt: NOW,
    rating: null,
    assignedToId: "staff1",
    handledByAi: true,
  };
  const v = studentTicketView(row);
  assert.equal(v.canRate, true);
  assert.equal(v.categoryLabel, "Technical problem");
  assert.equal("assignedToId" in v, false);
  assert.equal("handledByAi" in v, false);
  assert.equal(studentTicketView({ ...row, rating: 4 }).canRate, false);
  assert.equal(studentTicketView({ ...row, status: "open", resolvedAt: null }).canRate, false);
  assert.equal(tooManyOpen(MAX_OPEN_TICKETS - 1), false);
  assert.equal(tooManyOpen(MAX_OPEN_TICKETS), true);
});

import {
  MAX_POST_CHARS,
  MAX_TOPIC_CHARS,
  checkDelete,
  checkPost,
  checkTopic,
  descendantIds,
  postView,
} from "../src/lib/forum-rules.js";
import { isEarliestResponse } from "../src/lib/course-evaluation.js";

test("forum topics: length limits and the student daily cap; staff are not capped (STU028)", () => {
  assert.equal(checkTopic("x", { isStaff: false, topicsToday: 0 }).ok, false);
  assert.equal(
    checkTopic("x".repeat(MAX_TOPIC_CHARS + 1), { isStaff: false, topicsToday: 0 }).ok,
    false,
  );
  assert.equal(checkTopic("Week 3 questions", { isStaff: false, topicsToday: 2 }).ok, true);
  assert.equal(
    (checkTopic("Week 3 questions", { isStaff: false, topicsToday: 3 }) as { status: number })
      .status,
    429,
  );
  assert.equal(checkTopic("Week 3 questions", { isStaff: true, topicsToday: 50 }).ok, true);
});

test("forum posts: empty, too long, foreign parent and flooding are refused", () => {
  const ok = { forumId: "f1", parent: null, parentGiven: false, postsLastMinute: 0 };
  assert.equal(checkPost("  hello ", ok).ok, true);
  assert.equal(checkPost("   ", ok).ok, false);
  assert.equal(checkPost("x".repeat(MAX_POST_CHARS + 1), ok).ok, false);
  assert.equal(
    (
      checkPost("hi", { ...ok, parentGiven: true, parent: { forumId: "other" } }) as {
        status: number;
      }
    ).status,
    404,
  );
  assert.equal(
    (checkPost("hi", { ...ok, parentGiven: true, parent: null }) as { status: number }).status,
    404,
  );
  assert.equal(checkPost("hi", { ...ok, parentGiven: true, parent: { forumId: "f1" } }).ok, true);
  assert.equal((checkPost("hi", { ...ok, postsLastMinute: 6 }) as { status: number }).status, 429);
});

test("forum removal: author only while unanswered, staff any, replies go with it", () => {
  assert.equal(checkDelete({ isAuthor: true, isStaff: false, replyCount: 0 }).ok, true);
  assert.equal(checkDelete({ isAuthor: true, isStaff: false, replyCount: 2 }).ok, false);
  assert.equal(checkDelete({ isAuthor: false, isStaff: false, replyCount: 0 }).ok, false);
  assert.equal(checkDelete({ isAuthor: false, isStaff: true, replyCount: 4 }).ok, true);
  const posts = [
    { id: "a", parentId: null },
    { id: "b", parentId: "a" },
    { id: "c", parentId: "b" },
    { id: "d", parentId: null },
  ];
  assert.deepEqual(descendantIds(posts, "a").sort(), ["a", "b", "c"]);
  assert.deepEqual(descendantIds(posts, "d"), ["d"]);
});

test("forum post view carries a name, not an id", () => {
  const authors = new Map([
    ["u1", { name: "Amina", staff: false }],
    ["u2", { name: "Mr Kaburu", staff: true }],
  ]);
  const row = { id: "p", body: "hi", parentId: null, createdAt: NOW };
  const v1 = postView({ ...row, authorId: "u1" }, authors, "u1");
  assert.deepEqual([v1.authorName, v1.mine, v1.authorIsStaff], ["Amina", true, false]);
  assert.equal("authorId" in v1, false);
  assert.equal(postView({ ...row, authorId: "u2" }, authors, "u1").authorIsStaff, true);
  assert.equal(postView({ ...row, authorId: "gone" }, authors, "u1").authorName, "Former member");
});

test("course feedback: with two simultaneous submissions only the earliest survives (STU037)", () => {
  const rows = [
    { id: "b", createdAt: at(0) },
    { id: "a", createdAt: at(0) },
    { id: "c", createdAt: at(1) },
  ];
  assert.equal(isEarliestResponse(rows, "a"), true); // same instant: lowest id wins, deterministically
  assert.equal(isEarliestResponse(rows, "b"), false);
  assert.equal(isEarliestResponse(rows, "c"), false);
  assert.equal(isEarliestResponse([], "x"), true);
});

import { awardStatus, awardVerdict } from "../src/lib/badge-awards.js";

test("badge awards: unknown ids are 404, a trainer needs to teach the student, coordinators are college-wide (STU048)", () => {
  const base = { role: "TRAINER", teachesStudent: true, studentExists: true, badgeExists: true };
  assert.equal(awardVerdict(base).ok, true);
  assert.equal((awardVerdict({ ...base, studentExists: false }) as { status: number }).status, 404);
  assert.equal((awardVerdict({ ...base, badgeExists: false }) as { status: number }).status, 404);
  assert.equal(
    (awardVerdict({ ...base, teachesStudent: false }) as { status: number }).status,
    403,
  );
  assert.equal(
    awardVerdict({ ...base, role: "PROGRAMME_COORDINATOR", teachesStudent: false }).ok,
    true,
  );
  assert.equal(awardVerdict({ ...base, role: "SUPER_ADMIN", teachesStudent: false }).ok, true);
  assert.equal(awardStatus(false), 201);
  assert.equal(awardStatus(true), 200);
});

import {
  MAX_EVIDENCE_FILES,
  evidenceFilesVerdict,
  mayReviewStudent,
} from "../src/lib/evidence-rules.js";

test("evidence files: own uploads only, not reused, capped (STU033)", () => {
  const assets = new Map([
    ["f1", { ownerUserId: "me" }],
    ["f2", { ownerUserId: "me" }],
    ["x", { ownerUserId: "other" }],
  ]);
  assert.equal(evidenceFilesVerdict(["f1", "f2"], "me", assets, new Set()).ok, true);
  assert.equal(evidenceFilesVerdict([], "me", assets, new Set()).ok, true);
  assert.equal(
    (evidenceFilesVerdict(["x"], "me", assets, new Set()) as { status: number }).status,
    403,
  );
  assert.equal(
    (evidenceFilesVerdict(["nope"], "me", assets, new Set()) as { status: number }).status,
    403,
  );
  assert.equal(
    (evidenceFilesVerdict(["f1"], "me", assets, new Set(["f1"])) as { status: number }).status,
    409,
  );
  const many = new Map(
    Array.from({ length: MAX_EVIDENCE_FILES + 1 }, (_, i) => [`m${i}`, { ownerUserId: "me" }]),
  );
  assert.equal(
    (evidenceFilesVerdict([...many.keys()], "me", many, new Set()) as { status: number }).status,
    400,
  );
  assert.equal(evidenceFilesVerdict(["f1", "f1"], "me", assets, new Set()).ok, true); // a repeated id is one file
});

test("evidence review: a trainer needs a shared unit; examiners and admins see everyone (STU033)", () => {
  const taught = new Set(["u1", "u2"]);
  assert.equal(mayReviewStudent("TRAINER", ["u2", "u9"], taught), true);
  assert.equal(mayReviewStudent("TRAINER", ["u9"], taught), false);
  assert.equal(mayReviewStudent("TRAINER", [], taught), false);
  assert.equal(mayReviewStudent("EXAMINATION_OFFICER", [], new Set()), true);
  assert.equal(mayReviewStudent("SUPER_ADMIN", [], new Set()), true);
  assert.equal(mayReviewStudent("STUDENT", ["u1"], taught), false);
});
