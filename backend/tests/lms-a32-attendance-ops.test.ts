import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/attendance-ops-rules.ts";
const now = new Date("2026-10-27T10:00:00Z");
const day = (n: number) => new Date(now.getTime() + n * 86_400_000);
const P = R.DEFAULT_ATTENDANCE_POLICY;

test("ATT012: policy is clamped and the red line stays under the amber line", () => {
  assert.deepEqual(R.normaliseAttendancePolicy(null), P);
  const p = R.normaliseAttendancePolicy({
    lowPercent: 70,
    criticalPercent: 90,
    warnCooldownDays: 999,
    examMinPercent: -4,
    warnEnabled: "x",
  });
  assert.deepEqual(
    [p.lowPercent, p.criticalPercent, p.warnCooldownDays, p.examMinPercent, p.warnEnabled],
    [70, 69, 90, 0, true],
  );
  assert.equal(R.bandFor(80, P), "ok");
  assert.equal(R.bandFor(65, P), "warn");
  assert.equal(R.bandFor(40, P), "critical");
  assert.equal(R.bandFor(null, P), null);
});
test("ATT013: warnings respect cooldown, escalation and policy", () => {
  const base = { rate: 65, counted: 10, lastWarning: null, policy: P, now };
  assert.equal(R.warningDue(base), "low");
  assert.equal(R.warningDue({ ...base, rate: 40 }), "critical");
  assert.equal(R.warningDue({ ...base, rate: 90 }), null);
  assert.equal(R.warningDue({ ...base, counted: 2 }), null);
  assert.equal(R.warningDue({ ...base, rate: null }), null);
  assert.equal(R.warningDue({ ...base, policy: { ...P, warnEnabled: false } }), null);
  assert.equal(R.warningDue({ ...base, lastWarning: { level: "low", createdAt: day(-3) } }), null);
  assert.equal(
    R.warningDue({ ...base, lastWarning: { level: "low", createdAt: day(-20) } }),
    "low",
  );
  assert.equal(
    R.warningDue({ ...base, rate: 40, lastWarning: { level: "low", createdAt: day(-1) } }),
    "critical",
  );
  assert.match(R.warningText("critical", 42, "Plumbing").body, /Plumbing is 42%/);
});
test("ATT004/005: corrections", () => {
  const ok = {
    toStatus: "PRESENT",
    reason: "I was present but marked absent",
    sessionDate: day(-3),
    hadRecord: true,
  };
  assert.equal(R.correctionProblem(ok, P, now), null);
  assert.match(R.correctionProblem({ ...ok, toStatus: "HERE" }, P, now)!, /correct status/);
  assert.match(R.correctionProblem({ ...ok, reason: "wrong" }, P, now)!, /Explain/);
  assert.match(R.correctionProblem({ ...ok, sessionDate: day(2) }, P, now)!, /not happened/);
  assert.match(R.correctionProblem({ ...ok, sessionDate: day(-30) }, P, now)!, /within 14 days/);
  const r = { status: "pending", requestedById: "a", fromStatus: "ABSENT", toStatus: "PRESENT" };
  assert.match(R.correctionDecisionProblem(r, "a", true, null)!, /different person/);
  assert.match(R.correctionDecisionProblem(r, "b", false, " ")!, /why/);
  assert.match(
    R.correctionDecisionProblem({ ...r, fromStatus: "PRESENT" }, "b", true, null)!,
    /already has/,
  );
  assert.equal(R.correctionDecisionProblem(r, "b", true, null), null);
});
test("ATT003: attendance CSV parsing and validation", () => {
  assert.match(R.parseAttendanceCsv("a").problem!, /header row/);
  assert.match(R.parseAttendanceCsv("name,x\nA,1").problem!, /student number/);
  const p = R.parseAttendanceCsv(
    "Student Number,Status,Minutes Late,Note\nS1,present,,\nS2,late,15,Bus\nS3,late,,\nS4,sleeping,,\nS1,absent,,\nS9,absent,,\n,absent,,",
  );
  assert.equal(p.problem, null);
  assert.equal(p.rows.length, 7);
  const v = R.validateAttendanceRows(p.rows, new Set(["S1", "S2", "S3", "S4"]), day(-1), now);
  assert.deepEqual(
    v.ok.map((r) => r.studentNumber),
    ["S1", "S2"],
  );
  assert.deepEqual(
    v.errors.map((e) => e.line),
    [4, 5, 6, 7, 8],
  );
  assert.match(v.errors[0].message, /minutes late/);
  assert.match(v.errors[1].message, /not a status/);
  assert.match(v.errors[2].message, /more than once/);
  assert.match(v.errors[3].message, /not on the class list/);
  assert.equal(R.validateAttendanceRows(p.rows, new Set(["S1"]), day(3), now).ok.length, 0);
  assert.match(
    R.attendanceImportProblem({ status: "committed", okCount: 1, errorCount: 0 }, false)!,
    /already/,
  );
  assert.match(
    R.attendanceImportProblem({ status: "preview", okCount: 1, errorCount: 1 }, false)!,
    /errors/,
  );
  assert.equal(
    R.attendanceImportProblem({ status: "preview", okCount: 1, errorCount: 1 }, true),
    null,
  );
});
test("ATT008: excuses", () => {
  const ok = {
    reasonCode: "medical",
    evidenceNote: "Hospital letter attached",
    fromDate: day(-4),
    toDate: day(-2),
  };
  assert.equal(R.excuseProblem(ok, now), null);
  assert.match(R.excuseProblem({ ...ok, reasonCode: "tired" }, now)!, /reason/);
  assert.match(R.excuseProblem({ ...ok, evidenceNote: "x" }, now)!, /Describe/);
  assert.match(R.excuseProblem({ ...ok, toDate: day(-9) }, now)!, /before the start/);
  assert.match(R.excuseProblem({ ...ok, fromDate: day(-100), toDate: day(-2) }, now)!, /60 days/);
  assert.match(
    R.excuseProblem({ ...ok, fromDate: day(-50), toDate: day(-45) }, now)!,
    /within 30 days/,
  );
  assert.match(
    R.excuseDecisionProblem({ status: "pending", studentId: "s" }, "s", "u", "r", true, null)!,
    /your own/,
  );
  assert.match(
    R.excuseDecisionProblem({ status: "pending", studentId: "s" }, null, "r", "r", true, null)!,
    /different person/,
  );
  assert.equal(
    R.excuseDecisionProblem({ status: "pending", studentId: "s" }, null, "u", "r", true, null),
    null,
  );
  assert.equal(
    R.excuseCovers({ fromDate: day(-4), toDate: day(-2), status: "approved" }, day(-3)),
    true,
  );
  assert.equal(
    R.excuseCovers({ fromDate: day(-4), toDate: day(-2), status: "pending" }, day(-3)),
    false,
  );
  assert.equal(
    R.excuseCovers({ fromDate: day(-4), toDate: day(-2), status: "approved" }, day(0)),
    false,
  );
});
test("ATT010: change entries only list real changes", () => {
  const out = R.changeEntries(
    new Map([
      ["a", "PRESENT"],
      ["b", "ABSENT"],
    ]),
    [
      { studentId: "a", status: "PRESENT" },
      { studentId: "b", status: "EXCUSED" },
      { studentId: "c", status: "LATE" },
    ],
  );
  assert.deepEqual(out, [
    { studentId: "b", fromStatus: "ABSENT", toStatus: "EXCUSED" },
    { studentId: "c", fromStatus: null, toStatus: "LATE" },
  ]);
});
test("ATT020: who may view attendance", () => {
  assert.deepEqual(
    R.attendanceViewAllowed(
      { role: "STUDENT", userId: "u", teachesCourse: false },
      { userId: "u" },
    ),
    { allowed: true, scope: "own" },
  );
  assert.equal(
    R.attendanceViewAllowed(
      { role: "STUDENT", userId: "u", teachesCourse: false },
      { userId: "other" },
    ).allowed,
    false,
  );
  assert.equal(
    R.attendanceViewAllowed({ role: "TRAINER", userId: "t", teachesCourse: true }, { userId: "s" })
      .scope,
    "course",
  );
  assert.equal(
    R.attendanceViewAllowed({ role: "TRAINER", userId: "t", teachesCourse: false }, { userId: "s" })
      .allowed,
    false,
  );
  assert.equal(
    R.attendanceViewAllowed(
      { role: "QA_OFFICER", userId: "q", teachesCourse: false },
      { userId: "s" },
    ).scope,
    "institution",
  );
  assert.deepEqual(R.classmateView([{ studentId: "a" }, { studentId: "b" }], "b"), [
    { studentId: "b" },
  ]);
});
test("ATT021/022: session tags and exam attendance", () => {
  assert.match(R.sessionTagProblem({ kind: "party" })!, /kind of session/);
  assert.match(R.sessionTagProblem({ kind: "assessment" })!, /Choose the assessment/);
  assert.match(R.sessionTagProblem({ kind: "practical", assessmentId: "a" })!, /Only assessment/);
  assert.equal(R.sessionTagProblem({ kind: "practical", title: "Welding lab" }), null);
  const roster = [
    { studentId: "s1", userId: "u1" },
    { studentId: "s2", userId: "u2" },
    { studentId: "s3", userId: "u3" },
  ];
  const sched = new Date("2026-10-27T08:00:00Z");
  const out = R.attendanceFromExam(
    roster,
    [
      { studentUserId: "u1", startedAt: new Date("2026-10-27T08:03:00Z") },
      { studentUserId: "u2", startedAt: new Date("2026-10-27T08:40:00Z") },
      { studentUserId: "u2", startedAt: new Date("2026-10-27T09:00:00Z") },
    ],
    sched,
    10,
  );
  assert.deepEqual(out, [
    { studentId: "s1", status: "PRESENT", minutesLate: null },
    { studentId: "s2", status: "LATE", minutesLate: 40 },
    { studentId: "s3", status: "ABSENT", minutesLate: null },
  ]);
});
test("ATT023: attendance gate honours excused sessions and the off switch", () => {
  const rows = [
    { status: "PRESENT" },
    { status: "ABSENT" },
    { status: "ABSENT" },
    { status: "EXCUSED" },
  ];
  assert.deepEqual(R.attendanceGate(rows, 0), { allowed: true, rate: null, message: null });
  const g = R.attendanceGate(rows, 50);
  assert.equal(g.allowed, false);
  assert.equal(g.rate, 33);
  assert.match(g.message!, /33%.*at least 50%/);
  assert.equal(R.attendanceGate(rows, 30).allowed, true);
  assert.equal(R.attendanceGate([{ status: "EXCUSED" }], 80).allowed, true);
});
test("ATT024: participation", () => {
  assert.match(R.participationProblem({ kind: "napping", points: 1 })!, /kind of participation/);
  assert.match(R.participationProblem({ kind: "question", points: 9 })!, /1 to 5/);
  assert.equal(R.participationProblem({ kind: "lab_work", points: 3 }), null);
  const s = R.participationSummary([
    { studentId: "a", kind: "question", points: 2 },
    { studentId: "b", kind: "lab_work", points: 5 },
    { studentId: "a", kind: "question", points: 2 },
    { studentId: "a", kind: "discussion", points: 1 },
  ]);
  assert.deepEqual(
    s.map((x) => [x.studentId, x.points, x.events]),
    [
      ["a", 5, 3],
      ["b", 5, 1],
    ],
  );
  assert.deepEqual(s[0].kinds, { question: 2, discussion: 1 });
});
