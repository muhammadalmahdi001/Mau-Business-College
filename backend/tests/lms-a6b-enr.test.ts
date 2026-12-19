import test from "node:test";
import assert from "node:assert/strict";
import {
  academicStatusProblem,
  planEnrolment,
  withdrawProblem,
  parseStudentNumbers,
  summariseBulk,
  buildRoster,
  rosterCsvRows,
  rosterFileName,
} from "../src/lib/enrolment-eligibility.ts";
import { toCsv } from "../src/lib/quiz-engine.ts";

const row = (o: Partial<Parameters<typeof planEnrolment>[0][number]> = {}) => ({
  id: "e1",
  unitId: "u",
  courseId: null,
  semester: "2026-S1",
  status: "in_progress",
  ...o,
});

test("academic status blocks suspended, excluded, graduated, withdrawn, on-leave; active passes", () => {
  for (const s of ["SUSPENDED", "EXCLUDED", "GRADUATED", "WITHDRAWN", "ON_LEAVE"])
    assert.match(academicStatusProblem(s)!, /cannot be enrolled/);
  assert.equal(academicStatusProblem("ACTIVE"), null);
  assert.equal(academicStatusProblem(undefined), null);
});

test("planEnrolment: create, refuse duplicate, reactivate withdrawn same term", () => {
  assert.deepEqual(planEnrolment([], "2026-S1"), { action: "create" });
  const dup = planEnrolment([row()], "2026-S1");
  assert.equal(dup.action, "refuse");
  assert.deepEqual(planEnrolment([row({ status: "withdrawn" })], "2026-S1"), {
    action: "reactivate",
    enrolmentId: "e1",
  });
});

test("planEnrolment: completed unit refused, failed/withdrawn in another term may be retaken, live elsewhere refused", () => {
  const done = planEnrolment([row({ semester: "2025-S2", status: "completed" })], "2026-S1");
  assert.equal(done.action === "refuse" && done.code, "ALREADY_COMPLETED");
  assert.deepEqual(planEnrolment([row({ semester: "2025-S2", status: "failed" })], "2026-S1"), {
    action: "create",
  });
  assert.deepEqual(planEnrolment([row({ semester: "2025-S2", status: "withdrawn" })], "2026-S1"), {
    action: "create",
  });
  const live = planEnrolment([row({ semester: "2025-S2" })], "2026-S1");
  assert.equal(live.action === "refuse" && /2025-S2/.test(live.message), true);
});

test("withdrawProblem only lets live enrolments through", () => {
  assert.equal(withdrawProblem("in_progress"), null);
  assert.match(withdrawProblem("completed")!, /academic record/);
  assert.match(withdrawProblem("failed")!, /academic record/);
  assert.equal(withdrawProblem("withdrawn"), "Already withdrawn.");
});

test("parseStudentNumbers splits on lines/commas/spaces, drops blanks, reports duplicates case-insensitively, caps size", () => {
  const p = parseStudentNumbers("S001, S002\n\nS003 s001;S004\r\nS002");
  assert.deepEqual(
    p.rows.map((r) => r.studentNumber),
    ["S001", "S002", "S003", "S004"],
  );
  assert.deepEqual(p.duplicates, ["s001", "S002"]);
  assert.equal(p.rows[2].line, 3);
  assert.equal(p.tooMany, false);
  const big = parseStudentNumbers(Array.from({ length: 501 }, (_, i) => `N${i}`).join("\n"));
  assert.equal(big.tooMany, true);
  assert.equal(big.rows.length, 500);
  assert.deepEqual(parseStudentNumbers("  \n ,; ").rows, []);
});

test("summariseBulk counts each outcome", () => {
  assert.deepEqual(
    summariseBulk([
      { studentNumber: "a", result: "enrolled" },
      { studentNumber: "b", result: "reactivated" },
      { studentNumber: "c", result: "skipped" },
      { studentNumber: "d", result: "enrolled" },
    ]),
    { total: 4, enrolled: 2, reactivated: 1, skipped: 1 },
  );
});

const src = (o: Record<string, unknown>) =>
  ({
    studentId: "s1",
    fullName: "Ann",
    studentNumber: "N1",
    status: "in_progress",
    semester: "2026-S1",
    courseId: null,
    createdAt: "2026-01-01",
    ...o,
  }) as Parameters<typeof buildRoster>[0][number];

test("buildRoster excludes other courses' students and withdrawn rows, keeps legacy unit-level rows, one row per student, sorted", () => {
  const rows = [
    src({ studentId: "s1", fullName: "Zed", courseId: "c1" }),
    src({ studentId: "s2", fullName: "Amy", courseId: "c2" }), // other course on same unit
    src({ studentId: "s3", fullName: "Bob", courseId: null }), // legacy
    src({ studentId: "s4", fullName: "Cat", courseId: "c1", status: "withdrawn" }),
    src({
      studentId: "s1",
      fullName: "Zed",
      courseId: "c1",
      semester: "2025-S1",
      status: "failed",
      createdAt: "2025-01-01",
    }), // older duplicate
  ];
  const r = buildRoster(rows, "c1");
  assert.deepEqual(
    r.map((x) => x.fullName),
    ["Bob", "Zed"],
  );
  assert.equal(r.find((x) => x.studentId === "s1")!.semester, "2026-S1");
  assert.equal(buildRoster(rows, "c1", { includeWithdrawn: true }).length, 3);
});

test("roster CSV has header, rows, and neutralises formula-leading names", () => {
  const csv = toCsv(
    rosterCsvRows([
      src({ fullName: '=HYPERLINK("x")', studentNumber: "N9" }),
      src({ fullName: "Doe, Jane", studentNumber: "N2" }),
    ]),
  );
  const lines = csv.trim().split("\r\n");
  assert.equal(lines[0], "Student number,Name,Semester,Status");
  assert.match(lines[1], /'=HYPERLINK/);
  assert.match(lines[2], /"Doe, Jane"/);
});

test("rosterFileName is a safe slug with date", () => {
  assert.equal(
    rosterFileName("Intro to C++ / Lab!", new Date("2026-10-17T00:00:00Z")),
    "roster-intro-to-c-lab-2026-10-17.csv",
  );
  assert.equal(
    rosterFileName("???", new Date("2026-10-17T00:00:00Z")),
    "roster-course-2026-10-17.csv",
  );
});

import { studentCourseList } from "../src/lib/enrolment-eligibility.ts";
const crs = (id: string, o: Record<string, unknown> = {}) => ({
  id,
  title: `T${id}`,
  lmsEngine: "NATIVE",
  archivedAt: null,
  isTemplate: false,
  publishedAt: new Date(),
  trainer: null,
  ...o,
});

test("studentCourseList: hides withdrawn/archived/template, dedupes, live first, legacy unit rows only expand published courses", () => {
  const list = studentCourseList([
    { status: "completed", semester: "2025", unit: { title: "U1", courses: [] }, course: crs("a") },
    {
      status: "in_progress",
      semester: "2026",
      unit: { title: "U1", courses: [] },
      course: crs("a"),
    },
    { status: "withdrawn", semester: "2026", unit: { title: "U2", courses: [] }, course: crs("w") },
    {
      status: "in_progress",
      semester: "2026",
      unit: {
        title: "U3",
        courses: [
          crs("p"),
          crs("draft", { publishedAt: null }),
          crs("old", { archivedAt: new Date() }),
          crs("tpl", { isTemplate: true }),
        ],
      },
      course: null,
    },
    {
      status: "failed",
      semester: "2024",
      unit: { title: "U4", courses: [] },
      course: crs("f", { trainer: { fullName: "Tr" } }),
    },
  ]);
  assert.deepEqual(
    list.map((c) => c.courseId),
    ["a", "p", "f"],
  );
  assert.equal(list[0].status, "in_progress");
  assert.equal(list[2].trainerName, "Tr");
  assert.equal(list[1].trainerName, "Unassigned");
});
