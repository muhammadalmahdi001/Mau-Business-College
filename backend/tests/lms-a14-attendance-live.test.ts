import test from "node:test";
import assert from "node:assert/strict";
import {
  absenceStreak,
  analytics,
  attendanceCsvRows,
  attendanceRate,
  bySession,
  checkAttendance,
  courseSummary,
  normaliseEntry,
  rateBand,
  statusOf,
  studentHistory,
  suggestFromJoin,
  summaryCsvRows,
  unmarkable,
} from "../src/lib/attendance-rules.js";
import {
  isMissed,
  liveAnalytics,
  sessionReport,
  sessionReportCsvRows,
} from "../src/lib/live-class-utils.js";
import { parseRecordingsXml } from "../src/lib/bigbluebutton.js";
import { progressionAlerts } from "../src/lib/batch72.js";
import { toCsv } from "../src/lib/quiz-engine.js";

const NOW = new Date("2026-10-20T12:00:00Z");
const DAY = new Date("2026-10-19T00:00:00Z");

// ---- ATT006 / ATT007: statuses -------------------------------------------------------------------------------
test("the old present boolean still works and maps to present / absent (ATT006)", () => {
  const c = checkAttendance(
    [
      { studentId: "a", present: true },
      { studentId: "b", present: false },
    ],
    DAY,
    NOW,
  );
  assert.ok(c.ok);
  if (c.ok) {
    assert.deepEqual(
      c.records.map((r) => [r.status, r.present]),
      [
        ["PRESENT", true],
        ["ABSENT", false],
      ],
    );
  }
});

test("late and present both mean attended; absent and excused do not (ATT007)", () => {
  const c = checkAttendance(
    [
      { studentId: "a", status: "late", minutesLate: 12, note: " bus broke down " },
      { studentId: "b", status: "EXCUSED" },
      { studentId: "c", status: "Absent" },
      { studentId: "d", status: "PRESENT" },
    ],
    DAY,
    NOW,
  );
  assert.ok(c.ok);
  if (c.ok) {
    assert.deepEqual(
      c.records.map((r) => r.present),
      [true, false, false, true],
    );
    assert.equal(c.records[0].minutesLate, 12);
    assert.equal(c.records[0].note, "bus broke down");
  }
});

test("bad statuses, contradictions and silly minutes are refused with a plain message", () => {
  assert.equal(typeof normaliseEntry({ studentId: "a", status: "sleeping" }), "string");
  assert.equal(typeof normaliseEntry({ studentId: "a" }), "string");
  assert.equal(
    normaliseEntry({ studentId: "a", status: "ABSENT", present: true }),
    "A student can't be both present and absent.",
  );
  assert.equal(typeof normaliseEntry({ studentId: "a", status: "LATE", minutesLate: 0 }), "string");
  assert.equal(
    typeof normaliseEntry({ studentId: "a", status: "LATE", minutesLate: 1.5 }),
    "string",
  );
  assert.equal(
    typeof normaliseEntry({ studentId: "a", status: "PRESENT", note: "x".repeat(501) }),
    "string",
  );
  // minutes late only mean something for a late student
  const n = normaliseEntry({ studentId: "a", status: "PRESENT", minutesLate: 20 });
  assert.equal(typeof n === "string" ? null : n.minutesLate, null);
});

test("the earlier checks still hold (duplicates, future, empty, old, withdrawn)", () => {
  assert.equal(
    checkAttendance(
      [
        { studentId: "a", present: true },
        { studentId: "a", status: "LATE" },
      ],
      DAY,
      NOW,
    ).ok,
    false,
  );
  assert.equal(checkAttendance([], DAY, NOW).ok, false);
  assert.equal(
    checkAttendance([{ studentId: "a", present: true }], new Date("2026-10-21T00:00:00Z"), NOW).ok,
    false,
  );
  assert.equal(
    checkAttendance([{ studentId: "a", present: true }], new Date("2025-01-01T00:00:00Z"), NOW).ok,
    false,
  );
  assert.deepEqual(
    unmarkable(
      ["a", "b", "c"],
      [
        { studentId: "a", status: "in_progress" },
        { studentId: "b", status: "withdrawn" },
      ],
    ),
    ["b", "c"],
  );
});

test("a row written before the status column existed (present:false next to the default PRESENT) is absent", () => {
  assert.equal(statusOf({ status: "PRESENT", present: false }), "ABSENT");
  assert.equal(statusOf({ present: false }), "ABSENT");
  assert.equal(statusOf({ present: true }), "PRESENT");
  assert.equal(statusOf({ status: "EXCUSED", present: false }), "EXCUSED");
  assert.equal(statusOf({ status: "LATE", present: true }), "LATE");
});

// ---- ATT011: the one percentage -----------------------------------------------------------------------------------
test("late counts as attended and excused sessions are not held against the student (ATT011)", () => {
  const r = attendanceRate([
    { status: "PRESENT" },
    { status: "LATE" },
    { status: "ABSENT" },
    { status: "EXCUSED" },
    { status: "EXCUSED" },
  ]);
  assert.equal(r.sessions, 5);
  assert.equal(r.counted, 3);
  assert.equal(r.attended, 2);
  assert.equal(r.rate, 67);
});

test("no counted session means no percentage rather than 0% (an all-excused student is not at risk)", () => {
  assert.equal(attendanceRate([]).rate, null);
  assert.equal(attendanceRate([{ status: "EXCUSED" }]).rate, null);
  assert.equal(rateBand(null), null);
  assert.equal(rateBand(75), "ok");
  assert.equal(rateBand(74), "warn");
  assert.equal(rateBand(59), "critical");
});

test("the student alert uses the same percentage, and ignores excused sessions", () => {
  const rows = [
    ...Array(4).fill({ present: true, status: "PRESENT" }),
    ...Array(6).fill({ present: false, status: "EXCUSED" }),
  ];
  const none = progressionAlerts({ enrollments: [], attendance: rows, invoices: [], holds: 0 });
  assert.equal(
    none.some((a) => a.code === "LOW_ATTENDANCE"),
    false,
  ); // 4 counted sessions: too few to alert
  const low = progressionAlerts({
    enrollments: [],
    attendance: [...Array(2).fill({ present: true }), ...Array(5).fill({ present: false })],
    invoices: [],
    holds: 0,
  });
  const a = low.find((x) => x.code === "LOW_ATTENDANCE");
  assert.ok(a);
  assert.equal(a?.severity, "critical"); // 2 of 7 = 29%
});

// ---- ATT015 / ATT016 / ATT025: summaries, history, analytics -----------------------------------------------------------
const roster = [
  { studentId: "s1", fullName: "Amina", studentNumber: "A1" },
  { studentId: "s2", fullName: "Brian", studentNumber: "B2" },
  { studentId: "s3", fullName: "Chao", studentNumber: "C3" },
];
const rows = [
  { studentId: "s1", sessionDate: "2026-10-12T00:00:00Z", status: "PRESENT" },
  { studentId: "s2", sessionDate: "2026-10-12T00:00:00Z", status: "ABSENT" },
  { studentId: "s1", sessionDate: "2026-10-14T00:00:00Z", status: "LATE" },
  { studentId: "s2", sessionDate: "2026-10-14T00:00:00Z", status: "ABSENT" },
  { studentId: "s1", sessionDate: "2026-10-16T00:00:00Z", status: "PRESENT" },
  { studentId: "s2", sessionDate: "2026-10-16T00:00:00Z", status: "ABSENT" },
  { studentId: "ghost", sessionDate: "2026-10-16T00:00:00Z", status: "ABSENT" }, // withdrawn: not on the roster
];

test("the course summary has one row per person on the roster, lowest first, and ignores people who left (ATT015)", () => {
  const s = courseSummary(roster, rows);
  assert.equal(s.sessionCount, 3);
  assert.deepEqual(
    s.students.map((x) => x.studentId),
    ["s2", "s1", "s3"],
  ); // 0%, 100%, no sessions last
  assert.equal(s.students[2].rate, null);
  assert.equal(s.students[2].sessions, 0);
  assert.equal(s.belowThreshold, 1);
  assert.equal(s.overall.sessions, 6); // the withdrawn student's row is not in the class figure
  assert.equal(s.overall.rate, 50);
});

test("attendance by session is oldest first and the streak counts current runs of absences (ATT025)", () => {
  // bySession is raw: it counts whoever has a row, including the withdrawn student on the 16th.
  assert.deepEqual(
    bySession(rows).map((x) => [x.date, x.rate]),
    [
      ["2026-10-12", 50],
      ["2026-10-14", 50],
      ["2026-10-16", 33],
    ],
  );
  assert.equal(absenceStreak(rows.filter((r) => r.studentId === "s2")), 3);
  assert.equal(absenceStreak(rows.filter((r) => r.studentId === "s1")), 0);
  // excused sessions neither extend nor break a run
  assert.equal(
    absenceStreak([
      { studentId: "x", sessionDate: "2026-10-12", status: "ABSENT" },
      { studentId: "x", sessionDate: "2026-10-14", status: "EXCUSED" },
      { studentId: "x", sessionDate: "2026-10-16", status: "ABSENT" },
    ]),
    2,
  );
  const a = analytics(roster, rows);
  assert.deepEqual(
    a.absenceStreaks.map((x) => [x.studentId, x.streak]),
    [["s2", 3]],
  );
  // analytics() looks at the class list only, so its trend agrees with the course summary (the withdrawn student is left out).
  assert.deepEqual(
    a.trend.map((x) => x.rate),
    [50, 50, 50],
  );
  assert.equal(a.overall.rate, courseSummary(roster, rows).overall.rate);
  assert.equal(a.lastSessionChange, 0);
  assert.deepEqual(a.bands, { ok: 1, warn: 0, critical: 1, none: 1 });
});

test("a student's history has an overall figure and one per course, by course name (ATT016)", () => {
  const h = studentHistory([
    { courseId: "c2", courseTitle: "Welding", sessionDate: "2026-10-12", status: "ABSENT" },
    { courseId: "c1", courseTitle: "Accounting", sessionDate: "2026-10-12", status: "PRESENT" },
    { courseId: "c1", courseTitle: "Accounting", sessionDate: "2026-10-14", status: "LATE" },
  ]);
  assert.deepEqual(
    h.courses.map((c) => [c.courseTitle, c.rate]),
    [
      ["Accounting", 100],
      ["Welding", 0],
    ],
  );
  assert.equal(h.overall.rate, 67);
});

// ---- ATT017: export -----------------------------------------------------------------------------------------------------
test("the attendance export is sorted, uses the status words, and neutralises spreadsheet formulas in notes (ATT017)", () => {
  const out = attendanceCsvRows([
    {
      sessionDate: "2026-10-14T00:00:00Z",
      status: "ABSENT",
      fullName: "Brian",
      studentNumber: "B2",
      note: '=HYPERLINK("x")',
    },
    {
      sessionDate: "2026-10-12T00:00:00Z",
      status: "LATE",
      fullName: "Amina",
      studentNumber: "A1",
      minutesLate: 15,
    },
  ]);
  assert.deepEqual(out[0], ["Date", "Student number", "Name", "Status", "Minutes late", "Note"]);
  assert.deepEqual(out[1], ["2026-10-12", "A1", "Amina", "LATE", 15, ""]);
  const csv = toCsv(out);
  assert.match(csv, /'=HYPERLINK/);
  const sum = summaryCsvRows(courseSummary(roster, rows).students);
  assert.equal(sum[0][7], "Attendance %");
  assert.equal(sum.length, 4);
});

// ---- join log -> suggested status (ATT007 / LIVE005) -----------------------------------------------------------------------
test("joining on time suggests present, joining after the grace period suggests late with the minutes, no join suggests absent", () => {
  const start = new Date("2026-10-19T08:00:00Z");
  assert.deepEqual(suggestFromJoin(new Date("2026-10-19T07:55:00Z"), start), {
    status: "PRESENT",
    minutesLate: null,
  });
  assert.deepEqual(suggestFromJoin(new Date("2026-10-19T08:10:00Z"), start), {
    status: "PRESENT",
    minutesLate: null,
  });
  assert.deepEqual(suggestFromJoin(new Date("2026-10-19T08:25:00Z"), start), {
    status: "LATE",
    minutesLate: 25,
  });
  assert.deepEqual(suggestFromJoin(null, start), { status: "ABSENT", minutesLate: null });
});

// ---- LIVE021: one session's report ----------------------------------------------------------------------------------------------
test("the session report shows who joined and when, what is saved, and who never showed (LIVE021)", () => {
  const scheduledAt = new Date("2026-10-19T08:00:00Z");
  const r = sessionReport({
    scheduledAt,
    roster: [
      { studentId: "s1", userId: "u1", fullName: "Amina", studentNumber: "A1" },
      { studentId: "s2", userId: "u2", fullName: "Brian", studentNumber: "B2" },
      { studentId: "s3", userId: "u3", fullName: "Chao", studentNumber: "C3" },
    ],
    joins: [
      { userId: "u1", joinedAt: new Date("2026-10-19T07:58:00Z") },
      { userId: "u2", joinedAt: new Date("2026-10-19T08:30:00Z") },
    ],
    records: [{ studentId: "s1", status: "PRESENT" }],
  });
  assert.equal(r.enrolled, 3);
  assert.equal(r.joined, 2);
  assert.equal(r.noShows, 1);
  assert.equal(r.joinRate, 67);
  assert.equal(r.notYetRecorded, 2);
  assert.deepEqual(
    r.rows.map((x) => [x.fullName, x.suggestedStatus, x.recordedStatus]),
    [
      ["Amina", "PRESENT", "PRESENT"],
      ["Brian", "LATE", null],
      ["Chao", "ABSENT", null],
    ],
  );
  assert.equal(r.rows[1].minutesAfterStart, 30);
  const csv = sessionReportCsvRows(r.rows);
  assert.equal(csv[0][0], "Student number");
  assert.equal(csv[2][2], "yes");
  assert.equal(csv[3][2], "no");
});

// ---- LIVE040: analytics ------------------------------------------------------------------------------------------------------------
test("live-class analytics count held, upcoming, missed and cancelled classes and the average join rate (LIVE040)", () => {
  const at = (iso: string) => new Date(iso);
  const stats = liveAnalytics(
    [
      {
        status: "ENDED",
        scheduledAt: at("2026-10-05T08:00:00Z"),
        durationMinutes: 60,
        joinedCount: 8,
        recordingUrl: "https://x",
        attendanceSyncedAt: at("2026-10-05T10:00:00Z"),
      },
      {
        status: "ENDED",
        scheduledAt: at("2026-10-12T08:00:00Z"),
        durationMinutes: 90,
        joinedCount: 6,
        attendanceSyncedAt: null,
      },
      {
        status: "CANCELLED",
        scheduledAt: at("2026-10-13T08:00:00Z"),
        durationMinutes: 60,
        joinedCount: 0,
      },
      {
        status: "SCHEDULED",
        scheduledAt: at("2026-10-01T08:00:00Z"),
        durationMinutes: 60,
        joinedCount: 0,
      }, // never started
      {
        status: "SCHEDULED",
        scheduledAt: at("2026-10-25T08:00:00Z"),
        durationMinutes: 60,
        joinedCount: 0,
      },
    ],
    10,
    NOW,
  );
  assert.deepEqual(stats, {
    total: 5,
    held: 2,
    upcoming: 1,
    cancelled: 1,
    missed: 1,
    averageJoinRate: 70,
    hoursTaught: 2.5,
    withRecording: 1,
    attendanceNotSaved: 1,
  });
  assert.equal(liveAnalytics([], 0, NOW).averageJoinRate, null);
});

test("a scheduled class whose whole slot has passed counts as missed; one in progress or upcoming does not", () => {
  assert.equal(isMissed("SCHEDULED", new Date("2026-10-20T06:00:00Z"), 60, NOW), true);
  assert.equal(isMissed("SCHEDULED", new Date("2026-10-20T11:30:00Z"), 60, NOW), false);
  assert.equal(isMissed("LIVE", new Date("2026-10-19T06:00:00Z"), 60, NOW), false);
});

// ---- LIVE017: recordings ---------------------------------------------------------------------------------------------------------------
test("BBB's getRecordings answer is read into playback links, preferring the presentation format and decoding &amp;", () => {
  const xml = `<response><returncode>SUCCESS</returncode><recordings>
    <recording><recordID>r1</recordID><state>processing</state><published>false</published><playback></playback></recording>
    <recording><recordID>r2</recordID><state>published</state><published>true</published><playback>
      <format><type>video</type><url>https://bbb.example/video/r2</url></format>
      <format><type>presentation</type><url>https://bbb.example/playback/presentation/2.3/r2?a=1&amp;b=2</url></format>
    </playback></recording></recordings></response>`;
  const recs = parseRecordingsXml(xml);
  assert.equal(recs.length, 2);
  assert.equal(recs[0].url, null);
  assert.equal(recs[0].published, false);
  assert.equal(recs[1].url, "https://bbb.example/playback/presentation/2.3/r2?a=1&b=2");
  assert.deepEqual(
    parseRecordingsXml(
      "<response><returncode>SUCCESS</returncode><recordings></recordings></response>",
    ),
    [],
  );
});
