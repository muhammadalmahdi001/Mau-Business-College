// A17 — course reports and analytics (ANA/RPT). Pure-library tests; no database.
import test from "node:test";
import assert from "node:assert/strict";
import {
  anonymise,
  assignmentSubmissions,
  atRiskReport,
  attendanceReport,
  competencyReport,
  completionReport,
  courseEntity,
  courseProgress,
  enrolmentReport,
  gradeDistribution,
  inactivity,
  interventionReport,
  learningDifficulty,
  maySeeSensitive,
  mayRunCourseReports,
  missingWork,
  nextDueAt,
  parseEntity,
  parseTemplateFilters,
  pseudonymLabels,
  quizPerformance,
  reportDef,
  trainerActivity,
  REPORT_CATALOGUE,
  COURSE_REPORT_KEYS,
} from "../src/lib/report-rules.js";
import { subscriptionDue } from "../src/lib/task-escalation.js";

const now = new Date("2026-10-22T09:00:00Z");
const d = (iso: string) => new Date(iso + "T00:00:00Z");
const people = Array.from({ length: 6 }, (_, i) => ({
  studentId: `s${i + 1}`,
  userId: `u${i + 1}`,
  fullName: `Learner ${String.fromCharCode(65 + i)}`,
  studentNumber: `ST00${i + 1}`,
}));

test("every report in the catalogue has a key, label and at least one checklist code", () => {
  assert.equal(REPORT_CATALOGUE.length, COURSE_REPORT_KEYS.length);
  for (const r of REPORT_CATALOGUE) {
    assert.ok(r.label && r.description);
    assert.ok(r.codes.length > 0);
    assert.equal(reportDef(r.key)?.key, r.key);
  }
  assert.equal(reportDef("nope"), null);
});

test("course progress: unpublished lessons do not count, nobody passes 100%, least progress first", () => {
  const out = courseProgress({
    people: people.slice(0, 3),
    lessons: [
      { id: "l1", title: "A", published: true },
      { id: "l2", title: "B", published: true },
      { id: "l3", title: "Old", published: false },
    ],
    completed: [
      { studentId: "s1", lessonId: "l1" },
      { studentId: "s1", lessonId: "l2" },
      { studentId: "s1", lessonId: "l3" },
      { studentId: "s2", lessonId: "l1" },
    ],
    seconds: [
      { studentId: "s2", seconds: 1800, at: d("2026-10-20") },
      { studentId: "s2", seconds: 9000, at: d("2026-08-01") },
    ],
    lastLogin: new Map([["u1", d("2026-10-21")]]),
    now,
  });
  assert.equal(out.rows[0].Name, "Learner C"); // 0%
  const a = out.rows.find((r) => r.Name === "Learner A")!;
  assert.equal(a["Progress %"], 100);
  assert.equal(a["Lessons completed"], 2);
  assert.equal(out.rows.find((r) => r.Name === "Learner B")!["Minutes (last 30 days)"], 30); // the August samples are outside the window
  assert.equal(out.summary.lessonsInCourse, 2);
  assert.equal(out.summary.completedAll, 1);
});

test("enrolment lists withdrawn students; completion leaves them out of the rate", () => {
  const rows = [
    { ...people[0], status: "completed", semester: "S1", finalGrade: "A" },
    { ...people[1], status: "in_progress", semester: "S1", finalGrade: null },
    { ...people[2], status: "failed", semester: "S1", finalGrade: "E" },
    { ...people[3], status: "withdrawn", semester: "S1", finalGrade: null },
  ];
  const e = enrolmentReport({ people: rows });
  assert.equal(e.rows.length, 4);
  assert.equal(e.summary.withdrawn, 1);
  assert.equal(e.summary.in_progress, 1);
  const c = completionReport({ people: rows });
  assert.equal(c.rows.length, 3);
  assert.equal(c.summary.completionRatePercent, 33.3);
  assert.equal(c.summary.failed, 1);
});

test("assignment submissions: missing only counts after the deadline, one hand-in per person, withdrawn ignored", () => {
  const a = [
    { id: "a1", title: "Task 1", dueAt: d("2026-10-10"), totalMarks: 20, status: "PUBLISHED" },
    { id: "a2", title: "Task 2", dueAt: d("2026-11-10"), totalMarks: 10, status: "PUBLISHED" },
    { id: "a3", title: "Draft", dueAt: d("2026-10-01"), totalMarks: 10, status: "DRAFT" },
  ];
  const out = assignmentSubmissions({
    assignments: a,
    liveUserIds: ["u1", "u2", "u3", "u4"],
    now,
    submissions: [
      { assignmentId: "a1", userId: "u1", isLate: false, score: 18, submittedAt: d("2026-10-09") },
      { assignmentId: "a1", userId: "u1", isLate: false, score: 10, submittedAt: d("2026-10-09") },
      { assignmentId: "a1", userId: "u2", isLate: true, score: 10, submittedAt: d("2026-10-12") },
      {
        assignmentId: "a1",
        userId: "gone",
        isLate: false,
        score: 20,
        submittedAt: d("2026-10-09"),
      },
    ],
  });
  assert.equal(out.rows.length, 2); // the draft assignment is not listed
  const r1 = out.rows[0];
  assert.equal(r1.Submitted, 2);
  assert.equal(r1.Late, 1);
  assert.equal(r1.Missing, 2);
  assert.equal(r1["Submitted %"], 50);
  assert.equal(out.rows[1].Missing, null); // not due yet
});

test("assessment performance is ordered by date and shows the change from the previous one", () => {
  const out = quizPerformance({
    assessments: [
      {
        id: "q2",
        title: "Quiz 2",
        totalMarks: 10,
        passMark: null,
        at: d("2026-10-15"),
        scores: [4, 6, 8],
      },
      {
        id: "q1",
        title: "Quiz 1",
        totalMarks: 10,
        passMark: 50,
        at: d("2026-10-01"),
        scores: [5, 7, 9],
      },
      {
        id: "q3",
        title: "Quiz 3",
        totalMarks: 10,
        passMark: null,
        at: d("2026-10-20"),
        scores: [],
      },
    ],
  });
  assert.deepEqual(
    out.rows.map((r) => r.Assessment),
    ["Quiz 1", "Quiz 2", "Quiz 3"],
  );
  assert.equal(out.rows[0]["Average %"], 70);
  assert.equal(out.rows[1]["Average %"], 60);
  assert.equal(out.rows[1]["Change vs previous (points)"], -10);
  assert.equal(out.rows[0]["Pass rate %"], 100); // its own pass mark (50)
  assert.equal(out.rows[2]["Average %"], null);
  assert.equal(out.rows[2]["Change vs previous (points)"], null);
});

test("grade distribution spreads percentages over A-E and ignores junk", () => {
  const out = gradeDistribution([85, 72, 65, 55, 45, 20, NaN]);
  assert.deepEqual(
    out.rows.map((r) => r.Learners),
    [2, 1, 1, 1, 1],
  );
  assert.equal(out.summary.graded, 6);
  assert.equal(gradeDistribution([]).summary.graded, 0);
});

test("attendance report uses the one percentage; excused sessions are not held against a learner", () => {
  const rows = [
    { studentId: "s1", sessionDate: d("2026-10-01"), status: "PRESENT" },
    { studentId: "s1", sessionDate: d("2026-10-02"), status: "ABSENT" },
    { studentId: "s1", sessionDate: d("2026-10-03"), status: "EXCUSED" },
    { studentId: "s2", sessionDate: d("2026-10-01"), status: "ABSENT" },
    { studentId: "s2", sessionDate: d("2026-10-02"), status: "ABSENT" },
  ];
  const out = attendanceReport({ people: people.slice(0, 3), rows });
  assert.equal(out.rows[0].Name, "Learner B");
  assert.equal(out.rows[0]["Attendance %"], 0);
  assert.equal(out.rows.find((r) => r.Name === "Learner A")!["Attendance %"], 50);
  assert.equal(out.rows.find((r) => r.Name === "Learner C")!["Attendance %"], null);
  assert.equal(out.summary.sessionsRecorded, 3);
});

test("inactivity uses the later of sign-in and lesson activity; never-active learners come first", () => {
  const out = inactivity({
    people: people.slice(0, 4),
    now,
    lastLogin: new Map([
      ["u1", d("2026-09-01")],
      ["u2", d("2026-09-01")],
      ["u3", d("2026-10-21")],
    ]),
    lastLesson: new Map([["s2", d("2026-10-20")]]),
  });
  assert.deepEqual(
    out.rows.map((r) => r.Name),
    ["Learner D", "Learner A"],
  ); // B was active in a lesson, C signed in yesterday
  assert.equal(out.rows[0]["Days inactive"], null);
});

test("missing work respects approved extensions, drafts and future deadlines", () => {
  const out = missingWork({
    people: people.slice(0, 2),
    now,
    assignments: [
      { id: "a1", title: "T1", dueAt: d("2026-10-10"), status: "PUBLISHED" },
      { id: "a2", title: "T2", dueAt: d("2026-10-05"), status: "DRAFT" },
      { id: "a3", title: "T3", dueAt: d("2026-12-01"), status: "PUBLISHED" },
    ],
    handedIn: [],
    extensions: [{ assignmentId: "a1", userId: "u2", newDueAt: d("2026-11-01") }],
  });
  assert.equal(out.rows.length, 1);
  assert.equal(out.rows[0].Name, "Learner A");
  assert.equal(out.rows[0]["Days overdue"], 12);
});

test("at-risk lists one row per learner with all their signals, most signals first", () => {
  const out = atRiskReport({
    people: people.slice(0, 3),
    signals: [
      { studentId: "s2", signal: "inactive", detail: "Last active 2026-09-01" },
      { studentId: "s2", signal: "missing_work", detail: "T1 was due 2026-10-10" },
      { studentId: "s2", signal: "missing_work", detail: "T2 was due 2026-10-11" },
      { studentId: "s1", signal: "low_attendance", detail: "Attendance 50%" },
    ],
  });
  assert.equal(out.rows.length, 2);
  assert.equal(out.rows[0].Name, "Learner B");
  assert.equal(out.rows[0].Signals, 2);
  assert.match(String(out.rows[0]["What was found"]), /Inactive; Missing work/);
  assert.equal(out.summary.atRiskPercent, 66.7);
});

test("competency report: best level per learner counts, gaps flagged below the threshold, unassessed shown", () => {
  const out = competencyReport({
    classSize: 4,
    competencies: [
      {
        id: "c1",
        name: "Wiring",
        records: [
          { studentId: "s1", level: "developing" },
          { studentId: "s1", level: "competent" },
          { studentId: "s2", level: "advanced" },
          { studentId: "s3", level: "developing" },
        ],
      },
      { id: "c2", name: "Safety", records: [] },
    ],
  });
  assert.equal(out.rows[0].Competency, "Safety");
  assert.equal(out.rows[0].Gap, "Gap");
  assert.equal(out.rows[0]["Not yet assessed"], 4);
  const w = out.rows[1];
  assert.equal(w.Competent, 2);
  assert.equal(w.Developing, 1);
  assert.equal(w["Not yet assessed"], 1);
  assert.equal(w["Competent %"], 50);
  assert.equal(w.Gap, "");
});

test("interventions: newest first, days to close only for closed ones", () => {
  const out = interventionReport({
    items: [
      {
        fullName: "A",
        studentNumber: "1",
        reason: "Absent",
        action: null,
        status: "OPEN",
        outcome: null,
        createdAt: d("2026-10-10"),
        closedAt: null,
      },
      {
        fullName: "B",
        studentNumber: "2",
        reason: "Failing",
        action: "Tutoring",
        status: "CLOSED",
        outcome: "Improved",
        createdAt: d("2026-09-01"),
        closedAt: d("2026-09-11"),
      },
    ],
  });
  assert.equal(out.rows[0].Name, "A");
  assert.equal(out.rows[1]["Days to close"], 10);
  assert.equal(out.summary.open, 1);
  assert.equal(out.summary.averageDaysToClose, 10);
});

test("trainer activity: turnaround is over marked work only and ignores impossible dates", () => {
  const out = trainerActivity({
    lessonsPublished: 8,
    lessonsDraft: 2,
    assignmentsPublished: 3,
    marked: [
      { submittedAt: new Date("2026-10-01T00:00:00Z"), gradedAt: new Date("2026-10-02T00:00:00Z") },
      { submittedAt: new Date("2026-10-05T00:00:00Z"), gradedAt: new Date("2026-10-03T00:00:00Z") },
    ],
    awaitingMarking: 4,
    announcements: 5,
    liveClasses: 1,
  });
  assert.equal(out.summary.averageTurnaroundHours, 24);
  assert.equal(out.summary.awaitingMarking, 4);
  assert.equal(
    trainerActivity({
      lessonsPublished: 0,
      lessonsDraft: 0,
      assignmentsPublished: 0,
      marked: [],
      awaitingMarking: 0,
      announcements: 0,
      liveClasses: 0,
    }).summary.averageTurnaroundHours,
    null,
  );
});

test("learning difficulty ignores lessons with too few readers", () => {
  const out = learningDifficulty({
    lessons: [
      { title: "Hard", opened: 10, completed: 3 },
      { title: "Tiny", opened: 2, completed: 0 },
      { title: "Easy", opened: 10, completed: 9 },
    ],
    assessments: [
      { title: "Exam", marked: 8, passRate: 25 },
      { title: "Quiz", marked: 8, passRate: 90 },
      { title: "Few", marked: 2, passRate: 0 },
    ],
  });
  assert.deepEqual(
    out.rows.map((r) => r.Item),
    ["Exam", "Hard"],
  );
});

test("anonymising removes names and numbers, keeps rows distinguishable, and refuses small classes", () => {
  const def = reportDef("attendance")!;
  const base = attendanceReport({ people, rows: [] });
  const a = anonymise(base, def, people.length);
  assert.ok(a.ok);
  if (a.ok) {
    assert.equal(a.out.columns[0], "Learner");
    assert.ok(!a.out.columns.includes("Name"));
    assert.ok(!a.out.columns.includes("Student number"));
    assert.equal(new Set(a.out.rows.map((r) => r.Learner)).size, 6);
    assert.ok(
      !JSON.stringify(a.out.rows).includes("ST001") &&
        !JSON.stringify(a.out.rows).includes("Learner A"),
    );
  }
  const small = anonymise(attendanceReport({ people: people.slice(0, 3), rows: [] }), def, 3);
  assert.equal(small.ok, false);
  const agg = reportDef("quiz-performance")!;
  assert.ok(
    anonymise({ columns: ["Assessment"], rows: [{ Assessment: "Q" }], summary: {} }, agg, 2).ok,
  ); // aggregated reports hold no names
  assert.equal(pseudonymLabels(["b", "a", "a"]).get("a"), "Learner 001");
});

test("who may run which report", () => {
  assert.equal(mayRunCourseReports("STUDENT"), false);
  assert.equal(mayRunCourseReports("TRAINER"), true);
  assert.equal(mayRunCourseReports("FINANCE_OFFICER"), false);
  assert.equal(maySeeSensitive("TRAINER"), true);
  assert.equal(maySeeSensitive("QA_OFFICER"), false);
  assert.equal(maySeeSensitive("REGISTRAR"), false);
});

test("saved template entity and filters round-trip and reject garbage", () => {
  assert.equal(parseEntity(courseEntity("at-risk")), "at-risk");
  assert.equal(parseEntity("course:bogus"), null);
  assert.equal(parseEntity("students"), null);
  assert.deepEqual(parseTemplateFilters({ courseId: "c1", anonymise: true, days: 14 }), {
    courseId: "c1",
    anonymise: true,
    days: 14,
  });
  assert.deepEqual(parseTemplateFilters({ courseId: "c1", days: 9999 }), {
    courseId: "c1",
    anonymise: false,
    days: null,
  });
  assert.equal(parseTemplateFilters({ anonymise: true }), null);
  assert.equal(parseTemplateFilters(null), null);
});

test("the next-due time agrees with the scheduler's own rule", () => {
  for (const f of ["daily", "weekly", "monthly"]) {
    const last = d("2026-10-01");
    const due = nextDueAt(f, last, now);
    assert.equal(subscriptionDue(f, last, new Date(due.getTime() - 60_000)), false);
    assert.equal(subscriptionDue(f, last, due), true);
  }
  assert.equal(nextDueAt("weekly", null, now).getTime(), now.getTime());
});
