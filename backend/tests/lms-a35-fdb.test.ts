import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/a35-fdb-rules.ts";

const now = new Date("2026-11-10T09:00:00Z");
const d = (days: number) => new Date(now.getTime() + days * 86_400_000);
const Q = (type: string, extra: object = {}) => ({
  id: type,
  type,
  prompt: `Question ${type}`,
  ...extra,
});

test("FDB010: question types validate and summarise", () => {
  assert.equal(R.questionProblem({ type: "likert", prompt: "I learnt a lot" }), null);
  assert.match(
    R.questionProblem({ type: "single", prompt: "Pick one", options: ["a"] })!,
    /two options/,
  );
  assert.match(
    R.questionProblem({ type: "text", prompt: "Comment", options: ["x", "y"] })!,
    /don't take options/,
  );
  assert.match(R.questionProblem({ type: "star", prompt: "Whatever" })!, /one of/);
  const qs = [
    Q("likert"),
    Q("nps"),
    Q("single", { options: ["Yes", "No"] }),
    Q("multi", { options: ["A", "B", "C"] }),
    Q("text", { required: false }),
  ];
  assert.equal(
    R.validateAnswers(qs, [
      { questionId: "likert", value: 4 },
      { questionId: "nps", value: 9 },
      { questionId: "single", value: "Yes" },
      { questionId: "multi", value: ["B", "A"] },
    ]).problem,
    null,
  );
  assert.match(R.validateAnswers(qs, [{ questionId: "likert", value: 6 }]).problem!, /1 to 5/);
  assert.match(R.validateAnswers(qs, [{ questionId: "likert", value: 4 }]).problem!, /Answer/);
  assert.match(
    R.validateAnswers(qs, [
      { questionId: "likert", value: 4 },
      { questionId: "nps", value: 11 },
    ]).problem!,
    /0 to 10/,
  );
  assert.match(
    R.validateAnswers(qs, [{ questionId: "ghost", value: 1 }]).problem!,
    /not in this survey/,
  );
  const s = R.summariseQuestion(
    Q("nps"),
    [9, 10, 5, 8].map((v) => ({
      questionId: "nps",
      valueNum: v,
      valueText: null,
      valueJson: null,
    })),
    { withComments: false, enough: true },
  ) as { score: number; promoters: number };
  assert.equal(s.promoters, 2);
  assert.equal(s.score, 25);
  const lk = R.summariseQuestion(
    Q("likert"),
    [4, 5, 2].map((v) => ({ questionId: "likert", valueNum: v, valueText: null, valueJson: null })),
    { withComments: false, enough: true },
  ) as { average: number; favourablePct: number };
  assert.equal(lk.average, 3.67);
  assert.equal(lk.favourablePct, 67);
});

test("FDB008/015: anonymity keys, k-anonymity and visibility", () => {
  const a = R.respondentKey("s1", "u1", "secret"),
    b = R.respondentKey("s1", "u1", "secret");
  assert.equal(a, b);
  assert.notEqual(a, R.respondentKey("s2", "u1", "secret"));
  assert.ok(!a.includes("u1"));
  assert.equal(R.enoughResponses(4, 5), false);
  assert.equal(R.enoughResponses(5, 5), true);
  assert.deepEqual(R.kAnonymousGroups({ A: 6, B: 2, C: 1 }, 5), { A: 9 });
  assert.deepEqual(R.kAnonymousGroups({ A: 6, B: 4, C: 3 }, 5), { A: 6, other: 7 });
  assert.equal(
    R.resultVisibility({ role: "TRAINER", isOwner: true, level: "comments_to_owner", n: 4, min: 5 })
      .visibility,
    "none",
  );
  assert.equal(
    R.resultVisibility({ role: "TRAINER", isOwner: true, level: "comments_to_owner", n: 5, min: 5 })
      .visibility,
    "comments",
  );
  assert.equal(
    R.resultVisibility({ role: "TRAINER", isOwner: true, level: "aggregate_only", n: 9, min: 5 })
      .visibility,
    "aggregate",
  );
  assert.equal(
    R.resultVisibility({ role: "TRAINER", isOwner: true, level: "comments_to_qa", n: 9, min: 5 })
      .visibility,
    "aggregate",
  );
  assert.equal(
    R.resultVisibility({
      role: "QA_OFFICER",
      isOwner: false,
      level: "comments_to_qa",
      n: 9,
      min: 5,
    }).visibility,
    "comments",
  );
  assert.equal(
    R.resultVisibility({ role: "STUDENT", isOwner: false, level: "aggregate_only", n: 99, min: 5 })
      .visibility,
    "none",
  );
  assert.match(
    R.definitionProblem({
      title: "Anon",
      questions: [{ type: "text", prompt: "Say" }],
      anonymous: true,
      minResponses: 2,
    })!,
    /at least 3/,
  );
});

test("FDB011/012: lifecycle, scheduling and reminders", () => {
  const live = { status: "scheduled", opensAt: d(-1), closesAt: d(5) };
  assert.equal(R.surveyState(live, now), "open");
  assert.equal(R.surveyState({ ...live, opensAt: d(1) }, now), "scheduled");
  assert.equal(R.surveyState({ ...live, closesAt: d(-0.1) }, now), "closed");
  assert.equal(R.surveyState({ ...live, status: "draft" }, now), "draft");
  assert.equal(R.sweepAction({ ...live, closedNotifiedAt: null }, now), "announce_open");
  assert.equal(
    R.sweepAction({ status: "open", opensAt: null, closesAt: d(-1), closedNotifiedAt: null }, now),
    "close",
  );
  assert.equal(
    R.sweepAction({ status: "open", opensAt: null, closesAt: d(-1), closedNotifiedAt: d(-1) }, now),
    null,
  );
  assert.match(R.scheduleProblem(d(3), d(2), now)!, /after it opens/);
  assert.match(R.scheduleProblem(null, d(-1), now)!, /future/);
  assert.equal(R.scheduleProblem(d(1), d(8), now), null);
  assert.equal(R.submitBlock(live, now, true)!.status, 409);
  assert.equal(R.submitBlock({ ...live, status: "closed" }, now, false)!.status, 403);
  const base = {
    status: "open",
    opensAt: d(-10),
    closesAt: d(5),
    reminderEveryDays: 3,
    lastReminderAt: null as Date | null,
  };
  assert.equal(R.reminderDue(base, now), true);
  assert.equal(R.reminderDue({ ...base, lastReminderAt: d(-1) }, now), false);
  assert.equal(R.reminderDue({ ...base, lastReminderAt: d(-3) }, now), true);
  assert.equal(R.reminderDue({ ...base, reminderEveryDays: 0 }, now), false);
  assert.match(R.reminderCopy("sw", "Maoni", d(2)).title, /Maoni/);
  assert.match(R.reminderCopy("xx", "Form", null).body, /Please answer/);
});

test("FDB014/016: export is anonymised and safe; moderation needs a reason", () => {
  const csv = R.surveyCsv(
    [
      { id: "a", prompt: "Rate" },
      { id: "b", prompt: "Say" },
    ],
    [{ n: 1, at: now, answers: { a: 4, b: '=HYPERLINK("x")' } }],
    { includeDate: true },
  );
  assert.match(csv, /^response,week,Rate,Say\n1,2026-W46,4,"'=HYPERLINK/);
  assert.ok(!csv.includes("09:00"));
  assert.equal(R.exportBlock(3, 5, "TRAINER") !== null, true);
  assert.equal(R.exportBlock(6, 5, "STUDENT") !== null, true);
  assert.equal(R.exportBlock(6, 5, "QA_OFFICER"), null);
  assert.deepEqual(R.abuseHints("You are an idiot, shut up"), ["idiot", "shut up"]);
  assert.match(R.moderationProblem("hidden", "no")!, /why/);
  assert.equal(R.moderationProblem("restored", null), null);
  assert.match(R.moderationProblem("deleted", "x")!, /Choose/);
});

test("FDB018/021/022: action loop and content review dates", () => {
  assert.match(
    R.actionLinkProblem({ finding: "low", dueDate: null, now, ownerUserId: "u" })!,
    /Describe/,
  );
  assert.match(
    R.actionLinkProblem({
      finding: "Clarity averaged 2.1 from 12",
      dueDate: null,
      now,
      ownerUserId: null,
    })!,
    /owner/,
  );
  assert.equal(
    R.actionLinkProblem({
      finding: "Clarity averaged 2.1 from 12",
      dueDate: d(14),
      now,
      ownerUserId: "u",
    }),
    null,
  );
  assert.equal(R.actionOverdue({ status: "OPEN", dueDate: d(-1) }, now), true);
  assert.equal(R.actionOverdue({ status: "DONE", dueDate: d(-1) }, now), false);
  const l = R.loopSummary(
    4,
    [
      { status: "DONE", dueDate: null },
      { status: "OPEN", dueDate: d(-2) },
      { status: "DROPPED", dueDate: null },
    ],
    now,
  );
  assert.equal(l.coveragePct, 75);
  assert.equal(l.overdue, 1);
  assert.equal(l.open, 1);
  assert.deepEqual(
    R.findingsFromSummary([
      { prompt: "Clarity", type: "rating", average: 2.8, n: 12 },
      { prompt: "Pace", type: "rating", average: 4.2, n: 12 },
      { prompt: "Recommend", type: "nps", score: -10, n: 12 },
    ]).length,
    2,
  );
  assert.equal(R.lessonReviewState(null, now), "unset");
  assert.equal(R.lessonReviewState(d(-1), now), "overdue");
  assert.equal(R.lessonReviewState(d(10), now), "due_soon");
  assert.equal(R.lessonReviewState(d(90), now), "ok");
  assert.match(R.reviewDateProblem(d(-5), now, null, null)!, /past/);
  assert.match(R.reviewDateProblem(d(200), now, d(10), "x")!, /reason/);
  assert.equal(R.reviewDateProblem(d(200), now, d(10), "Course is being rewritten"), null);
  const lessons = [
    { lessonId: "a", reviewDueDate: d(-3) },
    { lessonId: "b", reviewDueDate: d(-3) },
    { lessonId: "c", reviewDueDate: d(3) },
  ];
  assert.deepEqual(
    R.alertsToSend(lessons, new Set([`b:${d(-3).toISOString()}`]), now).map((x) => x.lessonId),
    ["a"],
  );
  assert.match(R.alertText(["A", "B"]).title, /2 lessons/);
});

test("FDB009/024: templates and learner report", () => {
  assert.equal(R.cloneName("Term survey"), "Term survey (copy)");
  assert.equal(R.cloneName("Term survey (copy)"), "Term survey (copy 2)");
  assert.equal(R.cloneName("Term survey (copy 2)"), "Term survey (copy 3)");
  for (const [k, f] of Object.entries(R.DEFAULT_FORMS))
    assert.equal(R.definitionProblem({ title: f.title, questions: f.questions }), null, k);
  const r = R.experienceReport({
    surveysAnswered: 2,
    surveysOpen: 1,
    ratings: [
      { label: "a", value: 2 },
      { label: "b", value: 3 },
    ],
    goals: { total: 2, achieved: 0 },
    selfAssessment: { average: 2, n: 3 },
    reflections: 0,
  });
  assert.equal(r.averageRating, 2.5);
  assert.equal(r.notes.length, 5);
});
