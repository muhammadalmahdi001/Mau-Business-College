import test from "node:test";
import assert from "node:assert/strict";
import * as S from "../src/lib/a34-stu-rules.ts";
const now = new Date("2026-11-10T09:00:00Z");
const d = (days: number) => new Date(now.getTime() + days * 86_400_000);
const h = (x: number) => new Date(now.getTime() + x * 3_600_000);

test("STU006: resume points to the next lesson after the last one done", () => {
  const L = (id: string, m: number, o: number) => ({
    id,
    title: id.toUpperCase(),
    courseId: "c",
    moduleOrder: m,
    order: o,
  });
  const lessons = [L("a", 1, 1), L("b", 1, 2), L("c", 2, 1), L("d", 2, 2)];
  const r = S.resumePoint(lessons, [
    { lessonId: "a", completedAt: d(-3) },
    { lessonId: "b", completedAt: d(-2) },
  ]);
  assert.deepEqual(
    [r.completed, r.percent, r.last?.id, r.next?.id, r.finished],
    [2, 50, "b", "c", false],
  );
  const skip = S.resumePoint(lessons, [
    { lessonId: "c", completedAt: d(-1) },
    { lessonId: "a", completedAt: d(-5) },
  ]);
  assert.equal(skip.last?.id, "c");
  assert.equal(skip.next?.id, "d");
  assert.equal(skip.skippedBefore, 1, "b was skipped");
  assert.equal(S.resumePoint(lessons, []).next?.id, "a");
  assert.equal(
    S.resumePoint(
      lessons,
      lessons.map((l) => ({ lessonId: l.id, completedAt: d(-1) })),
    ).finished,
    true,
  );
  assert.equal(S.resumePoint([], []).percent, 0);
  assert.equal(
    S.resumePoint(lessons, [{ lessonId: "d", completedAt: d(-1) }]).next?.id,
    "a",
    "wraps to the first unfinished lesson",
  );
  assert.equal(
    S.pickResumeCourse([
      { courseId: "x", title: "X", lastAt: d(-5), finished: false },
      { courseId: "y", title: "Y", lastAt: d(-1), finished: false },
      { courseId: "z", title: "Z", lastAt: d(0), finished: true },
    ])?.courseId,
    "y",
  );
});
test("STU010: goals", () => {
  assert.equal(
    S.goalProblem({ title: "Pass accounting", targetDate: d(30), now, activeGoals: 2 }),
    null,
  );
  assert.match(S.goalProblem({ title: "x", targetDate: null, now, activeGoals: 0 })!, /5 to 140/);
  assert.match(
    S.goalProblem({ title: "Pass accounting", targetDate: d(-5), now, activeGoals: 0 })!,
    /past/,
  );
  assert.match(
    S.goalProblem({ title: "Pass accounting", targetDate: d(900), now, activeGoals: 0 })!,
    /year/,
  );
  assert.match(
    S.goalProblem({ title: "Pass accounting", targetDate: null, now, activeGoals: 10 })!,
    /ten/,
  );
  assert.equal(S.progressProblem(50), null);
  assert.match(S.progressProblem(101)!, /0 to 100/);
  assert.match(S.progressProblem(1.5)!, /whole/);
  const g = (o: object) => ({
    status: "active",
    targetDate: d(10),
    progress: 50,
    createdAt: d(-10),
    ...o,
  });
  assert.equal(S.goalHealth(g({ status: "achieved" }), now), "achieved");
  assert.equal(S.goalHealth(g({ targetDate: d(-1) }), now), "overdue");
  assert.equal(S.goalHealth(g({ progress: 10 }), now), "behind");
  assert.equal(S.goalHealth(g({}), now), "on_track");
  assert.equal(S.goalHealth(g({ targetDate: null }), now), "open_ended");
  assert.equal(S.goalHealth(g({ status: "dropped" }), now), "dropped");
});
test("STU011: study plan validation and suggestions", () => {
  const it = {
    title: "Revise ledgers",
    startsAt: h(24),
    endsAt: h(25),
    now,
    others: [] as never[],
    kind: "study",
  };
  assert.equal(S.planItemProblem(it), null);
  assert.match(S.planItemProblem({ ...it, kind: "x" })!, /Kind/);
  assert.match(S.planItemProblem({ ...it, endsAt: h(24.1) })!, /15 minutes/);
  assert.match(S.planItemProblem({ ...it, startsAt: h(-5), endsAt: h(-4) })!, /passed/);
  assert.match(
    S.planItemProblem({ ...it, others: [{ startsAt: h(24.5), endsAt: h(26) }] })!,
    /overlaps/,
  );
  assert.match(
    S.planItemProblem({ ...it, startsAt: d(200), endsAt: new Date(d(200).getTime() + 3600000) })!,
    /120 days/,
  );
  const due = [
    { id: "a1", title: "Report", courseId: "c", dueAt: d(5), totalMarks: 60, submitted: false },
    { id: "a2", title: "Done", courseId: "c", dueAt: d(5), totalMarks: 60, submitted: true },
    { id: "a3", title: "Far", courseId: "c", dueAt: d(30), totalMarks: 60, submitted: false },
    { id: "a4", title: "Planned", courseId: "c", dueAt: d(3), totalMarks: 20, submitted: false },
  ];
  const s = S.suggestPlan(
    due,
    { studyDays: [0, 1, 2, 3, 4, 5, 6], startHour: 17 },
    [{ startsAt: h(1), endsAt: h(2), sourceKey: "asg:a4" }],
    now,
  );
  assert.deepEqual(
    s.map((x) => x.sourceKey),
    ["asg:a1"],
  );
  assert.ok(s[0].startsAt > now && s[0].endsAt < d(5));
  assert.equal(s[0].startsAt.getUTCHours(), 17);
  assert.deepEqual(S.suggestPlan(due, { studyDays: [], startHour: 17 }, [], now), []);
  const two = S.suggestPlan(
    [due[0], { ...due[0], id: "a5", title: "Other" }],
    { studyDays: [0, 1, 2, 3, 4, 5, 6], startHour: 17 },
    [],
    now,
  );
  assert.equal(two.length, 2);
  assert.notEqual(two[0].startsAt.getTime(), two[1].startsAt.getTime(), "blocks don't collide");
  const ps = S.planSummary(
    [
      { startsAt: h(5), endsAt: h(7), doneAt: null },
      { startsAt: h(-30), endsAt: h(-29), doneAt: null },
      { startsAt: h(-50), endsAt: h(-49), doneAt: h(-48) },
    ],
    now,
  );
  assert.deepEqual(ps, {
    upcomingThisWeek: 1,
    plannedHoursThisWeek: 2,
    missed: 1,
    completedHours: 1,
  });
});
test("STU015/STU040: reminders are validated, repeat correctly and speak the learner's language", () => {
  const r = { title: "Read chapter 3", remindAt: h(5), repeat: "none", now, activeCount: 0 };
  assert.equal(S.reminderProblem(r), null);
  assert.match(S.reminderProblem({ ...r, title: "x" })!, /3 to 120/);
  assert.match(S.reminderProblem({ ...r, repeat: "hourly" })!, /none, daily or weekly/);
  assert.match(S.reminderProblem({ ...r, remindAt: h(0) })!, /future/);
  assert.match(S.reminderProblem({ ...r, remindAt: d(200) })!, /180 days/);
  assert.match(S.reminderProblem({ ...r, activeCount: 50 })!, /50/);
  assert.equal(S.nextOccurrence(d(-2.5), "none", now), null);
  assert.equal(S.nextOccurrence(h(-12), "daily", now)!.getTime(), h(12).getTime());
  assert.equal(S.nextOccurrence(d(-10), "weekly", now)!.getTime(), d(4).getTime());
  assert.deepEqual(
    S.dueReminders(
      [
        { remindAt: h(-1), sentAt: null, cancelledAt: null },
        { remindAt: h(1), sentAt: null, cancelledAt: null },
        { remindAt: h(-1), sentAt: now, cancelledAt: null },
        { remindAt: h(-1), sentAt: null, cancelledAt: now },
      ],
      now,
    ).length,
    1,
  );
  assert.deepEqual(S.reminderText("en", "plan", "Revise ledgers"), {
    title: "Study time",
    body: "Time for: Revise ledgers",
  });
  assert.deepEqual(S.reminderText("sw", "plan", "Revise ledgers"), {
    title: "Wakati wa kusoma",
    body: "Ni wakati wa: Revise ledgers",
  });
  assert.equal(S.reminderText("xx", "goal", "G").title, "Goal check-in");
  assert.equal(S.reminderText("fr", "custom", "Bring ID").body, "Bring ID");
  assert.equal(S.quietHours(new Date("2026-11-10T20:00:00Z")), true, "23:00 in Nairobi");
  assert.equal(S.quietHours(new Date("2026-11-10T09:00:00Z")), false);
});
test("STU026: feedback acknowledgement", () => {
  const ok = {
    graded: true,
    hasFeedback: true,
    alreadyAcked: false,
    question: null,
    understood: true,
  };
  assert.equal(S.ackProblem(ok), null);
  assert.match(S.ackProblem({ ...ok, graded: false })!, /no feedback/);
  assert.match(S.ackProblem({ ...ok, hasFeedback: false })!, /without written/);
  assert.match(S.ackProblem({ ...ok, alreadyAcked: true })!, /already/);
  assert.match(S.ackProblem({ ...ok, understood: false })!, /unclear/);
  assert.equal(
    S.ackProblem({ ...ok, understood: false, question: "I don't see why question 4 lost marks." }),
    null,
  );
  const u = S.unackedFeedback(
    [
      { id: "1", gradedAt: d(-5), feedback: "Good" },
      { id: "2", gradedAt: d(-1), feedback: "Ok" },
      { id: "3", gradedAt: d(-9), feedback: " " },
      { id: "4", gradedAt: null, feedback: "x" },
      { id: "5", gradedAt: d(-2), feedback: "Seen" },
    ],
    new Set(["5"]),
    now,
  );
  assert.deepEqual(
    u.map((x) => [x.id, x.waitingDays]),
    [
      ["1", 5],
      ["2", 1],
    ],
  );
});
test("STU029: message rate limits and trainer responsiveness", () => {
  assert.equal(S.messageRateProblem(2, 10), null);
  assert.match(S.messageRateProblem(5, 5)!, /quickly/);
  assert.match(S.messageRateProblem(0, 100)!, /limit/);
  const r = S.responsiveness(
    [
      { fromLearner: h(-100), reply: h(-98) },
      { fromLearner: h(-60), reply: h(-50) },
      { fromLearner: h(-10), reply: null },
      { fromLearner: h(-80), reply: null },
    ],
    now,
  );
  assert.deepEqual(r, {
    received: 4,
    replied: 2,
    medianReplyHours: 10,
    waiting: 2,
    waitingOver48h: 1,
  });
  assert.equal(S.responsiveness([], now).medianReplyHours, null);
});
test("STU030: study groups", () => {
  assert.equal(S.groupProblem({ name: "Ledger crew", maxMembers: 6, groupsInCourse: 0 }), null);
  assert.match(S.groupProblem({ name: "x", maxMembers: 6, groupsInCourse: 0 })!, /3 to 60/);
  assert.match(
    S.groupProblem({ name: "Ledger crew", maxMembers: 1, groupsInCourse: 0 })!,
    /2 to 12/,
  );
  assert.match(S.groupProblem({ name: "Ledger crew", maxMembers: 6, groupsInCourse: 3 })!, /three/);
  const j = {
    status: "open",
    members: 3,
    max: 6,
    alreadyIn: false,
    enrolled: true,
    groupsInCourse: 0,
  };
  assert.equal(S.joinProblem(j), null);
  assert.match(S.joinProblem({ ...j, enrolled: false })!, /enrolled/);
  assert.match(S.joinProblem({ ...j, status: "closed" })!, /closed/);
  assert.match(S.joinProblem({ ...j, alreadyIn: true })!, /already in this/);
  assert.match(S.joinProblem({ ...j, members: 6 })!, /full/);
  assert.equal(S.groupPostProblem("hi", "message"), null);
  assert.match(S.groupPostProblem("", "message")!, /Write/);
  assert.match(S.groupPostProblem("x".repeat(1501), "message")!, /too long/);
  assert.equal(S.groupPostProblem("x".repeat(1501), "note"), null);
  assert.match(S.groupPostProblem("x", "file")!, /message or a note/);
  assert.equal(
    S.nextOwner(
      [
        { studentUserId: "a", role: "owner", joinedAt: d(-5) },
        { studentUserId: "b", role: "member", joinedAt: d(-4) },
        { studentUserId: "c", role: "member", joinedAt: d(-3) },
      ],
      "a",
    ),
    "b",
  );
  assert.equal(S.nextOwner([{ studentUserId: "a", role: "owner", joinedAt: d(-5) }], "a"), null);
});
test("STU034/035: reflections and self-assessment calibration", () => {
  assert.equal(
    S.learnerReflectionProblem({
      prompt: S.LEARNER_PROMPTS[0],
      body: "I understood journal entries best because of the worked examples.",
    }),
    null,
  );
  assert.match(S.learnerReflectionProblem({ prompt: "?", body: "x".repeat(30) })!, /prompt/);
  assert.match(
    S.learnerReflectionProblem({ prompt: S.LEARNER_PROMPTS[0], body: "short" })!,
    /20 characters/,
  );
  assert.deepEqual(S.reflectionStreak([d(0), d(-7), d(-14), d(-30)], now), {
    weeks: 3,
    thisWeek: true,
  });
  assert.deepEqual(S.reflectionStreak([d(-7), d(-14)], now), { weeks: 2, thisWeek: false });
  assert.deepEqual(S.reflectionStreak([], now), { weeks: 0, thisWeek: false });
  assert.match(S.ratingProblem(6)!, /1 \(not at all/);
  assert.equal(S.ratingProblem(3), null);
  assert.deepEqual(S.calibrate(5, 50), { verdict: "overconfident", gap: 40 });
  assert.deepEqual(S.calibrate(2, 75), { verdict: "underconfident", gap: -35 });
  assert.equal(S.calibrate(4, 70).verdict, "aligned");
  assert.deepEqual(S.calibrate(3, null), { verdict: "no_evidence_yet", gap: null });
  const sum = S.selfAssessmentSummary(
    [
      { outcomeId: "o1", rating: 5, createdAt: d(-3) },
      { outcomeId: "o1", rating: 4, createdAt: d(-1) },
      { outcomeId: "o2", rating: 2, createdAt: d(-2) },
      { outcomeId: "o3", rating: 5, createdAt: d(-2) },
    ],
    new Map([
      ["o1", 60],
      ["o3", 40],
    ]),
  );
  assert.equal(sum.outcomes.find((o) => o.outcomeId === "o1")!.rating, 4, "latest rating counts");
  assert.deepEqual(sum.overconfident, ["o3"]);
  assert.deepEqual(sum.focus.sort(), ["o2", "o3"]);
});
test("STU038/040: preferences", () => {
  assert.equal(
    S.preferenceProblem({
      language: "sw",
      pace: "intensive",
      format: "audio",
      studyDays: [1, 3, 5],
      studyStartHour: 18,
      dailyGoalMinutes: 90,
    }),
    null,
  );
  assert.match(S.preferenceProblem({ language: "de" })!, /Language/);
  assert.match(S.preferenceProblem({ pace: "fast" })!, /Pace/);
  assert.match(S.preferenceProblem({ format: "vr" })!, /Format/);
  assert.match(S.preferenceProblem({ studyDays: [1, 1] })!, /each once/);
  assert.match(S.preferenceProblem({ studyDays: [7] })!, /0 \(Sunday\)/);
  assert.match(S.preferenceProblem({ studyStartHour: 3 })!, /5 and 21/);
  assert.match(S.preferenceProblem({ dailyGoalMinutes: 5 })!, /10 to 480/);
  assert.equal(S.preferenceProblem({ studyStartHour: null, dailyGoalMinutes: null }), null);
  const ls = [
    { id: "1", format: "text" },
    { id: "2", format: "video" },
    { id: "3", format: "video" },
  ];
  assert.deepEqual(
    S.lessonOrder(ls, "video").map((l) => l.id),
    ["2", "3", "1"],
  );
  assert.equal(S.lessonOrder(ls, "mixed"), ls);
});
test("STU043: offline sync operations are validated, deduplicated and conflict-checked", () => {
  const op = (o: object = {}) => ({
    clientOpId: "op-12345678",
    kind: "lesson_complete",
    clientTime: h(-3),
    payload: { lessonId: "l1" },
    ...o,
  });
  assert.equal(S.syncOpProblem(op(), now), null);
  assert.match(S.syncOpProblem(op({ clientOpId: "x" }), now)!, /unique id/);
  assert.match(S.syncOpProblem(op({ kind: "delete_course" }), now)!, /Unknown change/);
  assert.match(S.syncOpProblem(op({ clientTime: h(1) }), now)!, /ahead/);
  assert.match(S.syncOpProblem(op({ clientTime: d(-20) }), now)!, /older than 14/);
  assert.match(S.syncOpProblem(op({ clientTime: new Date("x") }), now)!, /valid time/);
  assert.match(S.syncOpProblem(op({ payload: {} }), now)!, /lessonId/);
  assert.match(
    S.syncOpProblem(op({ kind: "goal_progress", payload: { goalId: "g", progress: 1.5 } }), now)!,
    /progress/,
  );
  assert.match(
    S.syncOpProblem(op({ kind: "reflection_add", payload: { body: "x" } }), now)!,
    /prompt and body/,
  );
  assert.match(
    S.syncOpProblem(
      op({ kind: "self_assessment", payload: { courseId: "c", outcomeId: "o" } }),
      now,
    )!,
    /rating/,
  );
  assert.equal(S.staleAgainstServer(h(-5), h(-1)), true);
  assert.equal(S.staleAgainstServer(h(-1), h(-5)), false);
  assert.equal(S.staleAgainstServer(h(-1), null), false);
  const dd = S.dedupeBatch([{ clientOpId: "a" }, { clientOpId: "b" }, { clientOpId: "a" }]);
  assert.deepEqual([dd.ops.length, dd.duplicates], [2, ["a"]]);
});
test("STU045/046: completion and outstanding-task summaries", () => {
  const f = {
    lessonsDone: 8,
    lessonsTotal: 10,
    assignmentsGraded: 2,
    assignmentsTotal: 2,
    assessmentsDone: 0,
    assessmentsTotal: 1,
    attendancePercent: 90,
    averagePercent: 71,
    certificate: "none" as const,
  };
  const s = S.completionSummary(f);
  assert.equal(s.percent, Math.round(((0.8 + 1 + 0) / 3) * 100));
  assert.deepEqual(s.remaining, [
    { item: "lessons", left: 2 },
    { item: "assessments", left: 1 },
  ]);
  assert.equal(s.complete, false);
  assert.equal(s.nextStep, "Finish 2 lessons");
  const done = S.completionSummary({
    ...f,
    lessonsDone: 10,
    assessmentsDone: 1,
    certificate: "pending",
  });
  assert.deepEqual(
    [done.percent, done.complete, done.nextStep],
    [100, true, "Your certificate is awaiting approval."],
  );
  assert.equal(
    S.completionSummary({ ...f, lessonsTotal: 0, assignmentsTotal: 0, assessmentsTotal: 0 })
      .complete,
    false,
  );
  assert.deepEqual(
    ["overdue", "today", "this_week", "later", "no_date"],
    [d(-1), h(5), d(3), d(20), null].map((x) => S.urgency(x, now)),
  );
  const o = S.outstandingSummary(
    [
      { kind: "assignment", id: "1", title: "Late", dueAt: d(-1) },
      { kind: "exam", id: "2", title: "Soon", dueAt: d(3) },
      { kind: "feedback", id: "3", title: "Read", dueAt: null },
      { kind: "quiz", id: "4", title: "Today", dueAt: h(3) },
      { kind: "assignment", id: "5", title: "Far", dueAt: d(30) },
    ],
    now,
  );
  assert.deepEqual(
    o.tasks.map((t) => t.id),
    ["1", "4", "2", "5", "3"],
  );
  assert.deepEqual([o.total, o.overdue, o.today, o.thisWeek, o.later], [5, 1, 1, 1, 1]);
  assert.equal(o.top.length, 5);
});
test("STU049: certificate access follows approval", () => {
  assert.deepEqual(S.certificateAccess({ revoked: false }, null, true), {
    accessible: true,
    reason: null,
  });
  assert.deepEqual(S.certificateAccess({ revoked: false }, { status: "approved" }, true), {
    accessible: true,
    reason: null,
  });
  assert.match(
    S.certificateAccess({ revoked: false }, { status: "pending" }, true).reason!,
    /awaiting approval/,
  );
  assert.match(
    S.certificateAccess({ revoked: false }, { status: "rejected" }, true).reason!,
    /not approved/,
  );
  assert.match(
    S.certificateAccess({ revoked: true }, { status: "approved" }, true).reason!,
    /withdrawn/,
  );
  assert.equal(
    S.certificateAccess({ revoked: false }, { status: "pending" }, false).accessible,
    true,
  );
  assert.equal(S.shareLinkProblem(24, 10), null);
  assert.match(S.shareLinkProblem(0, 10)!, /1 hour/);
  assert.match(S.shareLinkProblem(24, 500)!, /1 to 100/);
});
