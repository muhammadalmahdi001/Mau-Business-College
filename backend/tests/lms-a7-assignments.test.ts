import test from "node:test";
import assert from "node:assert/strict";
import {
  gradesVisibleAt,
  checkGradeSchedule,
  canOpenAssignmentFile,
  studentSubmissionView,
  peerReviewVerdict,
  type FileRef,
} from "../src/lib/assignment-access.ts";
import { classifyUpload, magicMatches } from "../src/lib/media-policy.ts";
import {
  submissionWindow,
  latePenaltyPct,
  applyPenalty,
  resubmitAllowance,
  validateFiles,
  validateContent,
  validateCriteria,
  scoreRubric,
  cleanAnnotations,
  moderationSample,
  assignmentAnalytics,
  receiptText,
  type AssignmentRules,
} from "../src/lib/assignment-engine.ts";

const T = (s: string) => new Date(s);
const rules = (o: Partial<AssignmentRules> = {}): AssignmentRules => ({
  status: "PUBLISHED",
  dueAt: T("2026-10-10T12:00:00Z"),
  releaseAt: null,
  cutoffAt: null,
  lateMode: "NONE",
  latePenaltyPctPerDay: 10,
  latePenaltyMaxPct: 50,
  maxResubmissions: 0,
  allowText: true,
  allowFiles: true,
  maxFiles: 3,
  maxFileMb: 5,
  allowedKinds: [],
  requireEvidence: false,
  ...o,
});

// ---- ASN047 / ASN037: held grades and scheduled release
test("held grades: hidden until released by hand or until the scheduled time", () => {
  const now = T("2026-10-18T10:00:00Z");
  assert.equal(gradesVisibleAt({ holdGrades: false, gradesReleasedAt: null }, now), true);
  assert.equal(gradesVisibleAt({ holdGrades: true, gradesReleasedAt: null }, now), false);
  assert.equal(
    gradesVisibleAt({ holdGrades: true, gradesReleasedAt: T("2026-10-17T00:00:00Z") }, now),
    true,
  );
  assert.equal(
    gradesVisibleAt(
      { holdGrades: true, gradesReleasedAt: null, gradesReleaseAt: T("2026-10-18T12:00:00Z") },
      now,
    ),
    false,
  );
  assert.equal(
    gradesVisibleAt(
      { holdGrades: true, gradesReleasedAt: null, gradesReleaseAt: T("2026-10-18T09:59:59Z") },
      now,
    ),
    true,
  );
});

test("scheduling a release needs held grades and a future time (unless unchanged)", () => {
  const now = T("2026-10-18T10:00:00Z");
  assert.equal(checkGradeSchedule({ holdGrades: true, gradesReleaseAt: null, now }), null);
  assert.match(
    checkGradeSchedule({ holdGrades: false, gradesReleaseAt: T("2026-10-20T00:00:00Z"), now })!,
    /Hold grades/,
  );
  assert.match(
    checkGradeSchedule({ holdGrades: true, gradesReleaseAt: T("2026-10-01T00:00:00Z"), now })!,
    /future/,
  );
  assert.equal(
    checkGradeSchedule({
      holdGrades: true,
      gradesReleaseAt: T("2026-10-01T00:00:00Z"),
      now,
      changed: false,
    }),
    null,
  );
  assert.equal(
    checkGradeSchedule({ holdGrades: true, gradesReleaseAt: T("2026-10-25T00:00:00Z"), now }),
    null,
  );
});

// ---- ASN031: group files
const asg = {
  courseId: "c1",
  holdGrades: false,
  gradesReleasedAt: null as Date | null,
  gradesReleaseAt: null as Date | null,
};
const ref = (o: Partial<FileRef> = {}): FileRef => ({
  studentUserId: "ann",
  groupId: "g1",
  fileAssetIds: ["f1"],
  feedbackAssetIds: [],
  assignment: asg,
  ...o,
});
const open = (o: Partial<Parameters<typeof canOpenAssignmentFile>[0]>) =>
  canOpenAssignmentFile({
    userId: "bob",
    assetId: "f1",
    ownerUserId: "ann",
    isAdmin: false,
    refs: [ref()],
    myGroupIds: new Set(["g1"]),
    staffCourseIds: new Set(),
    ...o,
  });

test("a group member can open a file a team-mate uploaded, even if the first row found is the team-mate's", () => {
  assert.equal(open({}), true);
  assert.equal(
    open({ refs: [ref({ studentUserId: "ann" }), ref({ studentUserId: "bob" })] }),
    true,
  );
});
test("file access: strangers, other groups and students of other courses are refused; staff, admin and uploader pass", () => {
  assert.equal(open({ userId: "eve", myGroupIds: new Set() }), false);
  assert.equal(open({ myGroupIds: new Set(["g2"]) }), false);
  assert.equal(
    open({ userId: "eve", myGroupIds: new Set(), staffCourseIds: new Set(["c1"]) }),
    true,
  );
  assert.equal(
    open({ userId: "eve", myGroupIds: new Set(), staffCourseIds: new Set(["other"]) }),
    false,
  );
  assert.equal(open({ userId: "eve", myGroupIds: new Set(), isAdmin: true }), true);
  assert.equal(open({ userId: "ann", myGroupIds: new Set() }), true);
});
test("feedback files stay hidden from students until the grade is visible, then open to the whole group", () => {
  const held = { ...asg, holdGrades: true };
  const fb = (a: typeof asg) =>
    open({
      assetId: "fb1",
      ownerUserId: "trainer",
      refs: [ref({ fileAssetIds: [], feedbackAssetIds: ["fb1"], assignment: a })],
    });
  assert.equal(fb(held), false);
  assert.equal(fb({ ...held, gradesReleasedAt: T("2026-10-17T00:00:00Z") }), true);
  assert.equal(fb({ ...held, gradesReleaseAt: T("2020-01-01T00:00:00Z") }), true);
});

// ---- ASN038 / ASN043: legacy submission view
const raw = {
  id: "s1",
  assignmentId: "a1",
  isDraft: false,
  textAnswer: "x",
  fileAssetIds: [],
  submittedAt: T("2026-10-09T00:00:00Z"),
  isLate: false,
  lateMinutes: null,
  versionCount: 1,
  needsRegrade: false,
  groupId: null,
  aiAssisted: false,
  score: 72,
  rawScore: 80,
  latePenaltyPct: 10,
  feedback: "Well done",
  criteriaScores: [{ name: "A", score: 8 }],
  competencyResult: null,
  annotations: [{ comment: "c" }],
  feedbackAssetIds: ["fb"],
  gradedAt: T("2026-10-12T00:00:00Z"),
  gradedById: "marker",
};
test("held grade: score, feedback, rubric rows, annotations, feedback files and marker are all withheld", () => {
  const v = studentSubmissionView(raw, false) as Record<string, unknown>;
  for (const k of [
    "score",
    "rawScore",
    "feedback",
    "criteriaScores",
    "annotations",
    "feedbackAssetIds",
    "latePenaltyPct",
    "gradedById",
  ])
    assert.equal(k in v, false, k);
  assert.equal(v.graded, true);
  assert.equal(v.gradeWithheld, true);
});
test("visible grade: marks and feedback shown, marker identity never", () => {
  const v = studentSubmissionView(raw, true) as Record<string, unknown>;
  assert.equal(v.score, 72);
  assert.equal(v.feedback, "Well done");
  assert.equal("gradedById" in v, false);
  assert.equal(v.gradeWithheld, false);
  assert.equal(studentSubmissionView(null, true), null);
  assert.equal(
    (studentSubmissionView({ ...raw, score: null }, false) as Record<string, unknown>)
      .gradeWithheld,
    false,
  );
});

// ---- ASN033: peer review gate
const pr = (o: Partial<Parameters<typeof peerReviewVerdict>[0]> = {}) =>
  peerReviewVerdict({
    reviewerId: "bob",
    reviewerIsStaff: false,
    reviewerEnrolled: true,
    reviewerGroupIds: new Set(),
    alreadyReviewed: false,
    submission: { studentUserId: "ann", isDraft: false, assignmentId: "a1", groupId: null },
    ...o,
  });
test("peer review: classmates only, handed-in assignment work, once, never your own or your group's", () => {
  assert.deepEqual(pr(), { ok: true });
  assert.equal((pr({ submission: null }) as { status: number }).status, 404);
  assert.equal(
    (
      pr({
        submission: { studentUserId: "ann", isDraft: true, assignmentId: "a1", groupId: null },
      }) as { status: number }
    ).status,
    404,
  );
  assert.equal(
    (
      pr({
        submission: { studentUserId: "ann", isDraft: false, assignmentId: null, groupId: null },
      }) as { status: number }
    ).status,
    404,
  ); // exam script
  assert.equal(
    (
      pr({
        submission: { studentUserId: "bob", isDraft: false, assignmentId: "a1", groupId: null },
      }) as { status: number }
    ).status,
    400,
  );
  assert.equal(
    (
      pr({
        reviewerGroupIds: new Set(["g1"]),
        submission: { studentUserId: "ann", isDraft: false, assignmentId: "a1", groupId: "g1" },
      }) as { status: number }
    ).status,
    400,
  );
  assert.equal((pr({ reviewerEnrolled: false }) as { status: number }).status, 403);
  assert.deepEqual(pr({ reviewerEnrolled: false, reviewerIsStaff: true }), { ok: true });
  assert.equal((pr({ alreadyReviewed: true }) as { status: number }).status, 409);
});

// ---- ASN008 / ASN010: plain-text upload
test("a .txt file can now be uploaded (it was rejected as an unknown type), HTML/script cannot", () => {
  const ok = classifyUpload("text/plain", "notes.txt");
  assert.equal(ok.ok, true);
  assert.equal(classifyUpload("text/plain", "notes.html").ok, false);
  assert.equal(classifyUpload("text/html", "x.txt").ok, false);
  assert.equal(magicMatches("text/plain", Buffer.from("hi")), true); // a two-byte file is fine
  assert.equal(magicMatches("text/plain", Buffer.from("line one\nline two\r\n\tindented")), true);
  assert.equal(magicMatches("text/plain", Buffer.from([0x4d, 0x5a, 0x00, 0x03, 0x00])), false); // binary with NULs
  assert.equal(magicMatches("text/plain", Buffer.alloc(0)), false);
  assert.equal(magicMatches("application/pdf", Buffer.from("%PD")), false); // other types keep the 8-byte minimum
});

// ---- ASN004/019/020/021/048: deadline, late rules, extensions
test("window: opens on release, open until due, late rules decide what happens after", () => {
  const due = T("2026-10-10T12:00:00Z");
  assert.equal(
    submissionWindow(rules({ releaseAt: T("2026-10-05T00:00:00Z") }), T("2026-10-04T00:00:00Z"))
      .state,
    "NOT_OPEN",
  );
  assert.equal(submissionWindow(rules(), due).state, "OPEN");
  assert.equal(submissionWindow(rules(), T("2026-10-10T12:00:01Z")).state, "CLOSED");
  const pen = submissionWindow(rules({ lateMode: "PENALTY" }), T("2026-10-11T13:00:00Z"));
  assert.equal(pen.state, "LATE");
  assert.equal(pen.lateDays, 2);
  assert.equal(pen.penaltyPct, 20);
  assert.equal(
    submissionWindow(rules({ lateMode: "ACCEPT" }), T("2026-10-30T00:00:00Z")).penaltyPct,
    0,
  );
  assert.equal(
    submissionWindow(
      rules({ lateMode: "PENALTY", cutoffAt: T("2026-10-12T12:00:00Z") }),
      T("2026-10-13T00:00:00Z"),
    ).state,
    "CLOSED",
  );
  assert.equal(submissionWindow(rules({ status: "DRAFT" }), due).state, "NOT_OPEN");
  assert.equal(submissionWindow(rules({ status: "ARCHIVED" }), due).state, "CLOSED");
});
test("an approved extension moves the deadline for that student only; a shorter 'extension' is ignored", () => {
  const after = T("2026-10-12T00:00:00Z");
  assert.equal(submissionWindow(rules(), after, T("2026-10-14T00:00:00Z")).state, "OPEN");
  assert.equal(
    submissionWindow(rules(), after, T("2026-10-14T00:00:00Z")).effectiveDueAt.toISOString(),
    "2026-10-14T00:00:00.000Z",
  );
  assert.equal(submissionWindow(rules(), after, T("2026-10-01T00:00:00Z")).state, "CLOSED");
  assert.equal(submissionWindow(rules(), after, null).state, "CLOSED");
});
test("late penalty accrues per started day, is capped, and never produces a negative mark", () => {
  assert.equal(latePenaltyPct(0, 10, 50), 0);
  assert.equal(latePenaltyPct(1, 10, 50), 10);
  assert.equal(latePenaltyPct(9, 10, 50), 50);
  assert.equal(applyPenalty(80, 25), 60);
  assert.equal(applyPenalty(80, 250), 0);
  assert.equal(applyPenalty(80, -5), 80);
});

// ---- ASN019/027: attempts
test("resubmission allowance counts versions beyond the first", () => {
  assert.deepEqual(resubmitAllowance(0, 1), { allowed: false, remaining: 0 });
  assert.deepEqual(resubmitAllowance(2, 1), { allowed: true, remaining: 2 });
  assert.deepEqual(resubmitAllowance(2, 3), { allowed: false, remaining: 0 });
});

// ---- ASN008-018: formats, counts, sizes, evidence
test("file rules: count, size, accepted kinds, uploads switched off", () => {
  const r = {
    allowFiles: true,
    maxFiles: 2,
    maxFileMb: 1,
    allowedKinds: ["pdf", "excel", "text"] as string[],
  };
  assert.deepEqual(
    validateFiles(
      [
        { name: "a.pdf", sizeBytes: 10 },
        { name: "b.xlsx", sizeBytes: 10 },
        { name: "n.txt", sizeBytes: 10 },
      ].slice(0, 2),
      r,
    ),
    [],
  );
  assert.match(
    validateFiles(
      [
        { name: "a.pdf", sizeBytes: 1 },
        { name: "b.pdf", sizeBytes: 1 },
        { name: "c.pdf", sizeBytes: 1 },
      ],
      r,
    )[0],
    /At most 2/,
  );
  assert.match(validateFiles([{ name: "a.docx", sizeBytes: 1 }], r)[0], /only pdf, excel, text/);
  assert.match(
    validateFiles([{ name: "a.pdf", sizeBytes: 2 * 1048576 }], r)[0],
    /larger than the 1 MB/,
  );
  assert.match(validateFiles([{ name: "a", sizeBytes: 1 }], r)[0], /only/);
  assert.match(
    validateFiles([{ name: "a.pdf", sizeBytes: 1 }], { ...r, allowFiles: false })[0],
    /does not accept file/,
  );
  assert.deepEqual(
    validateFiles(
      [
        { name: "x.mp4", sizeBytes: 1 },
        { name: "y.png", sizeBytes: 1 },
      ],
      { allowFiles: true, maxFiles: 5, maxFileMb: 5, allowedKinds: [] },
    ),
    [],
  );
});
test("content rules: typed or file, evidence for practicals, drafts may be empty", () => {
  const a = { allowText: true, allowFiles: true, requireEvidence: false };
  assert.match(validateContent("", 0, a, false)[0], /typed answer or attach/);
  assert.deepEqual(validateContent("", 0, a, true), []);
  assert.deepEqual(validateContent("answer", 0, a, false), []);
  assert.deepEqual(validateContent(null, 1, a, false), []);
  assert.match(
    validateContent("answer", 0, { ...a, requireEvidence: true }, false)[0],
    /evidence is required/i,
  );
  assert.match(validateContent("answer", 0, { ...a, allowText: false }, false)[0], /typed answers/);
});

// ---- ASN038: rubric
test("rubric: criteria must sum to the total, duplicates refused, scores bounded per criterion", () => {
  const ok = validateCriteria(
    [
      { name: "Method", maxMarks: 60 },
      { name: "Report", maxMarks: 40 },
    ],
    100,
  );
  assert.equal(ok.ok, true);
  assert.equal(validateCriteria([{ name: "A", maxMarks: 60 }], 100).ok, false);
  assert.equal(
    validateCriteria(
      [
        { name: "A", maxMarks: 50 },
        { name: "a", maxMarks: 50 },
      ],
      100,
    ).ok,
    false,
  );
  assert.equal(validateCriteria([], 100).ok, false);
  const crit = [
    { name: "Method", maxMarks: 60 },
    { name: "Report", maxMarks: 40 },
  ];
  assert.deepEqual(
    scoreRubric(crit, [
      { name: "Method", score: 45.5 },
      { name: "Report", score: 30 },
    ]).total,
    75.5,
  );
  assert.match(
    scoreRubric(crit, [
      { name: "Method", score: 61 },
      { name: "Report", score: 0 },
    ]).errors[0],
    /between 0 and 60/,
  );
  assert.match(
    scoreRubric(crit, [{ name: "Method", score: 1 }]).errors[0],
    /No mark given for "Report"/,
  );
  assert.match(
    scoreRubric(crit, [
      { name: "Method", score: 1 },
      { name: "Report", score: 1 },
      { name: "X", score: 1 },
    ]).errors[0],
    /Unknown criterion/,
  );
});

// ---- ASN043 / inline notes
test("annotations must point inside the text and carry a comment", () => {
  const r = cleanAnnotations("hello world", [
    { start: 6, end: 11, comment: " nice " },
    { start: 0, end: 5, comment: "greeting" },
  ]);
  assert.equal(r.ok && r.annotations[0].quote, "hello");
  assert.equal(r.ok && r.annotations[1].comment, "nice");
  assert.equal(cleanAnnotations("hi", [{ start: 0, end: 9, comment: "x" }]).ok, false);
  assert.equal(cleanAnnotations("hi", [{ start: 0, end: 1, comment: "  " }]).ok, false);
});

// ---- ASN046: moderation sample
test("moderation sample is deterministic, at least one script, and never larger than the cohort", () => {
  const ids = Array.from({ length: 20 }, (_, i) => `s${i}`);
  const a = moderationSample(ids, 10, "asg"),
    b = moderationSample([...ids].reverse(), 10, "asg");
  assert.equal(a.length, 2);
  assert.deepEqual(a, b);
  assert.equal(moderationSample(ids, 1, "asg").length, 1);
  assert.equal(moderationSample(ids, 100, "asg").length, 20);
  assert.deepEqual(moderationSample(ids, 0, "asg"), []);
  assert.deepEqual(moderationSample([], 50, "asg"), []);
});

// ---- ASN050 / ASN052 / ASN053 / ASN024: analytics, completion, receipts
test("analytics: counts hand-ins, drafts, lateness and what is still waiting", () => {
  const d = (s: string) => T(s);
  const subs = [
    {
      studentUserId: "a",
      score: 80,
      isLate: false,
      isDraft: false,
      submittedAt: d("2026-10-09T00:00:00Z"),
      gradedAt: d("2026-10-10T00:00:00Z"),
    },
    {
      studentUserId: "b",
      score: null,
      isLate: true,
      isDraft: false,
      submittedAt: d("2026-10-11T00:00:00Z"),
      gradedAt: null,
      needsRegrade: true,
    },
    {
      studentUserId: "c",
      score: null,
      isLate: false,
      isDraft: true,
      submittedAt: d("2026-10-09T00:00:00Z"),
      gradedAt: null,
    },
  ];
  const out = assignmentAnalytics(100, subs, 5);
  assert.equal(out.handedIn, 2);
  assert.equal(out.drafts, 1);
  assert.equal(out.notSubmitted, 3);
  assert.equal(out.graded, 1);
  assert.equal(out.awaitingGrading, 1);
  assert.equal(out.awaitingRegrade, 1);
  assert.equal(out.late, 1);
  assert.equal(out.onTimeRatePercent, 50);
  assert.equal(out.submissionRatePercent, 40);
  assert.equal(assignmentAnalytics(100, [], 0).submissionRatePercent, null);
});
test("receipt names the assignment, time, version, file count and lateness", () => {
  const t = receiptText("Jig drawing", T("2026-10-09T08:00:00Z"), 2, 3, true, "Keep this receipt.");
  assert.match(t, /Jig drawing/);
  assert.match(t, /2026-10-09T08:00:00.000Z/);
  assert.match(t, /version 2, late/);
  assert.match(t, /3 file\(s\)/);
  assert.match(t, /Keep this receipt/);
});

// ---- ASN027: invitation to resubmit is per submission and reopens the deadline
import { inviteResubmission, laterOf, MAX_EXTRA_ATTEMPTS } from "../src/lib/assignment-access.ts";
test("invitation adds attempts and a reopen date to one submission, capped, never shortening an existing window", () => {
  const now = T("2026-10-18T10:00:00Z");
  const first = inviteResubmission(
    { extraAttempts: 0, resubmitUntil: null },
    { extraAttempts: 1 },
    now,
  );
  assert.equal(first.extraAttempts, 1);
  assert.equal(first.resubmitUntil.toISOString(), "2026-11-01T10:00:00.000Z");
  const second = inviteResubmission(
    { extraAttempts: 1, resubmitUntil: T("2026-12-01T00:00:00Z") },
    { extraAttempts: 2, days: 3 },
    now,
  );
  assert.equal(second.extraAttempts, 3);
  assert.equal(second.resubmitUntil.toISOString(), "2026-12-01T00:00:00.000Z"); // later window kept
  const stale = inviteResubmission(
    { extraAttempts: 0, resubmitUntil: T("2026-10-01T00:00:00Z") },
    { extraAttempts: 1, days: 2 },
    now,
  );
  assert.equal(stale.resubmitUntil.toISOString(), "2026-10-20T10:00:00.000Z"); // an expired old window is replaced
  assert.equal(
    inviteResubmission({ extraAttempts: 9, resubmitUntil: null }, { extraAttempts: 3 }, now)
      .extraAttempts,
    MAX_EXTRA_ATTEMPTS,
  );
  assert.equal(
    inviteResubmission(
      { extraAttempts: 0, resubmitUntil: null },
      { extraAttempts: 1, days: 9999 },
      now,
    ).resubmitUntil.toISOString(),
    "2026-12-17T10:00:00.000Z",
  ); // capped at 60 days
});
test("an invited student can hand in after a closed deadline; one who was not invited cannot; the extra attempt is counted for them only", () => {
  const after = T("2026-10-20T00:00:00Z");
  const r = rules({ maxResubmissions: 0 });
  const invited = inviteResubmission(
    { extraAttempts: 0, resubmitUntil: null },
    { extraAttempts: 1 },
    T("2026-10-18T10:00:00Z"),
  );
  assert.equal(submissionWindow(r, after, laterOf(null, invited.resubmitUntil)).state, "OPEN");
  assert.equal(submissionWindow(r, after, laterOf(null, null)).state, "CLOSED");
  assert.equal(resubmitAllowance(r.maxResubmissions + invited.extraAttempts, 1).allowed, true);
  assert.equal(resubmitAllowance(r.maxResubmissions + 0, 1).allowed, false);
  assert.equal(resubmitAllowance(r.maxResubmissions + invited.extraAttempts, 2).allowed, false); // used it
  assert.equal(
    laterOf(T("2026-01-01T00:00:00Z"), T("2026-02-01T00:00:00Z"))!.toISOString(),
    "2026-02-01T00:00:00.000Z",
  );
  assert.equal(laterOf(null, null), null);
});

// ---- GRD019 / GRD020: a quiz's own visibility settings also govern the student gradebook
import { assessmentVisibleToStudent, assessmentClosesAt } from "../src/lib/grade-visibility.ts";
const asm = (o: Partial<Parameters<typeof assessmentVisibleToStudent>[0]> = {}) => ({
  resultsPublished: true,
  resultVisibility: "IMMEDIATE",
  markingMode: "IMMEDIATE",
  answerKeyReleaseAt: null,
  closesAt: null,
  scheduledAt: null,
  durationMinutes: null,
  ...o,
});
test("student gradebook: unpublished, hidden, not-yet-closed and deferred results are not shown", () => {
  const now = T("2026-10-18T10:00:00Z");
  assert.equal(assessmentVisibleToStudent(asm({ resultsPublished: false }), now), false);
  assert.equal(assessmentVisibleToStudent(asm(), now), true);
  assert.equal(assessmentVisibleToStudent(asm({ resultVisibility: "HIDDEN" }), now), false); // published but the quiz says hidden
  assert.equal(
    assessmentVisibleToStudent(
      asm({ resultVisibility: "AFTER_CLOSE", closesAt: T("2026-10-20T00:00:00Z") }),
      now,
    ),
    false,
  );
  assert.equal(
    assessmentVisibleToStudent(
      asm({ resultVisibility: "AFTER_CLOSE", closesAt: T("2026-10-17T00:00:00Z") }),
      now,
    ),
    true,
  );
  assert.equal(assessmentVisibleToStudent(asm({ resultVisibility: "AFTER_CLOSE" }), now), false); // close time unknown: stay hidden
  assert.equal(assessmentVisibleToStudent(asm({ resultVisibility: "ON_RELEASE" }), now), true);
  assert.equal(
    assessmentVisibleToStudent(asm({ resultVisibility: null, markingMode: null }), now),
    true,
  );
});
test("close time falls back to scheduled start plus duration", () => {
  assert.equal(
    assessmentClosesAt({
      closesAt: null,
      scheduledAt: T("2026-10-18T08:00:00Z"),
      durationMinutes: 90,
    })!.toISOString(),
    "2026-10-18T09:30:00.000Z",
  );
  assert.equal(
    assessmentClosesAt({
      closesAt: T("2026-10-19T00:00:00Z"),
      scheduledAt: T("2026-10-18T08:00:00Z"),
      durationMinutes: 90,
    })!.toISOString(),
    "2026-10-19T00:00:00.000Z",
  );
  assert.equal(
    assessmentClosesAt({ closesAt: null, scheduledAt: null, durationMinutes: 90 }),
    null,
  );
});

// ---- ASN046: QA / exam officers can reach the moderation screen; others cannot
import { canAccessPath } from "../../frontend/src/lib/role-access.ts";
test("assignment moderation screen is open to the roles the API accepts, and closed to students and finance", () => {
  for (const r of [
    "QA_OFFICER",
    "EXAMINATION_OFFICER",
    "DEPARTMENT_HEAD",
    "PROGRAMME_COORDINATOR",
    "SUPER_ADMIN",
  ])
    assert.equal(canAccessPath(r, "/admin/assignment-moderation"), true, r);
  for (const r of ["STUDENT", "FINANCE_OFFICER", "LIBRARIAN"])
    assert.equal(canAccessPath(r, "/admin/assignment-moderation"), false, r);
});
