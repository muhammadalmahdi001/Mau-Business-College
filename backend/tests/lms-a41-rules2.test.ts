import test from "node:test";
import assert from "node:assert/strict";
import * as s from "../src/lib/a41-srch-rules.ts";
import * as g from "../src/lib/a41-gam-rules.ts";
import * as w from "../src/lib/a41-wel-rules.ts";
import * as p from "../src/lib/a41-port-rules.ts";
const D = (x: string) => new Date(x),
  NOW = D("2026-11-07T10:00:00Z"),
  day = 86_400_000;

const entry = (o: Partial<s.Entry> & { title: string }): s.Entry => ({
  kind: "course",
  refId: o.title,
  courseId: "c1",
  body: "",
  keywords: "",
  visibility: "course",
  updatedAt: NOW,
  ...o,
});
const W = {
  course: { weight: 1, titleBoost: 3, recencyDays: 0 },
  lesson: { weight: 1, titleBoost: 3, recencyDays: 0 },
  glossary: { weight: 1, titleBoost: 3, recencyDays: 0 },
} as s.Weights;

test("SRCH002/005/006/007 scoring: title beats body, non-matches drop out, synonyms and typos flagged", () => {
  const syn = s.synonymMap(s.DEFAULT_SYNONYMS);
  const title = s.scoreEntry(
    entry({ title: "Accounting basics", body: "intro" }),
    ["accounting"],
    syn,
    W,
    NOW,
    "accounting",
  );
  const body = s.scoreEntry(
    entry({ title: "Intro", body: "this covers accounting basics" }),
    ["accounting"],
    syn,
    W,
    NOW,
    "accounting",
  );
  assert.ok(title && body && title.score > body.score);
  assert.equal(
    s.scoreEntry(entry({ title: "Marketing" }), ["accounting"], syn, W, NOW, "accounting"),
    null,
  );
  const viaSyn = s.scoreEntry(
    entry({ title: "Coursework brief" }),
    ["homework"],
    syn,
    W,
    NOW,
    "homework",
  );
  assert.ok(viaSyn && viaSyn.viaSynonym);
  const viaTypo = s.scoreEntry(
    entry({ title: "Assignment guide" }),
    ["asignment"],
    syn,
    W,
    NOW,
    "asignment",
  );
  assert.ok(viaTypo && viaTypo.viaTypo);
});

test("SRCH009 sorting is stable and honours each option", () => {
  const mk = (title: string, score: number, at: string, kind = "course") => ({
    score,
    entry: entry({ title, kind, updatedAt: D(at) }),
  });
  const rows = [
    mk("B", 5, "2026-01-01"),
    mk("A", 9, "2026-03-01", "lesson"),
    mk("C", 5, "2026-02-01"),
  ];
  assert.deepEqual(
    s.sortResults(rows, "relevance").map((r) => r.entry.title),
    ["A", "B", "C"],
  ); // tie on score → title
  assert.deepEqual(
    s.sortResults(rows, "newest").map((r) => r.entry.title),
    ["A", "C", "B"],
  );
  assert.deepEqual(
    s.sortResults(rows, "oldest").map((r) => r.entry.title),
    ["B", "C", "A"],
  );
  assert.deepEqual(
    s.sortResults(rows, "title").map((r) => r.entry.title),
    ["A", "B", "C"],
  );
  assert.equal(s.sortProblem("random")?.startsWith("Sort by one of"), true);
  assert.equal(s.sortProblem("kind"), null);
});

test("SRCH008 filters and facets", () => {
  const rows = [
    { entry: entry({ title: "a", kind: "course", courseId: "c1" }) },
    { entry: entry({ title: "b", kind: "lesson", courseId: "c1" }) },
    { entry: entry({ title: "c", kind: "lesson", courseId: "c2", updatedAt: D("2025-01-01") }) },
  ];
  assert.equal(s.applyFilters(rows, { kinds: ["lesson"] }).length, 2);
  assert.equal(s.applyFilters(rows, { courseId: "c2" }).length, 1);
  assert.equal(s.applyFilters(rows, { from: D("2026-01-01") }).length, 2);
  assert.deepEqual(s.facetCounts(rows), {
    kinds: { course: 1, lesson: 2 },
    courses: { c1: 2, c2: 1 },
  });
  assert.match(s.filterProblem({ kinds: ["bogus"] })!, /Kinds allowed/);
  assert.match(s.filterProblem({ from: D("2026-02-01"), to: D("2026-01-01") })!, /after/);
  assert.equal(s.filterProblem({}), null);
});

test("SRCH014/016/025 index text, weights and health", () => {
  assert.equal(
    s.indexText("<p>Hello <b>world</b></p> [link](http://x.y) # Title"),
    "Hello world link Title",
  );
  assert.equal(s.indexText(null), "");
  assert.equal(s.indexText("a".repeat(5000)).length, 4000);
  assert.ok(s.keywordsOf("Accounting basics", null, "Ledger and accounting").includes("ledger"));
  assert.equal(s.weightProblem({ kind: "course", weight: 1, titleBoost: 3, recencyDays: 0 }), null);
  assert.equal(
    s.weightProblem({ kind: "nope", weight: 1, titleBoost: 3, recencyDays: 0 }),
    "Unknown kind.",
  );
  assert.match(
    s.weightProblem({ kind: "course", weight: 9999, titleBoost: 3, recencyDays: 0 })!,
    /weight must be between/,
  );
  const base = {
    indexed: 100,
    stale: 0,
    lastRunAt: NOW,
    now: NOW,
    maxAgeHours: 24,
    probeMs: 100,
    probeOk: true,
  };
  assert.equal(s.healthStatus(base), "ok");
  assert.equal(s.healthStatus({ ...base, probeOk: false }), "down");
  assert.equal(s.healthStatus({ ...base, indexed: 0 }), "degraded");
  assert.equal(s.healthStatus({ ...base, probeMs: 3000 }), "degraded");
  assert.equal(s.healthStatus({ ...base, stale: 50 }), "degraded");
  assert.equal(
    s.healthStatus({ ...base, lastRunAt: new Date(NOW.getTime() - 48 * 3_600_000) }),
    "degraded",
  );
});

test("SRCH snippet centres on the match", () => {
  const body = "x ".repeat(100) + "the ledger is balanced " + "y ".repeat(100),
    out = s.snippet(body, ["ledger"], 80);
  assert.ok(out.includes("ledger") && out.startsWith("…") && out.endsWith("…"));
  assert.equal(s.snippet("", ["a"]), "");
});

test("GAM001/012 points: rule override, caps and eligibility", () => {
  assert.equal(g.pointsFor("lesson_complete", null), g.DEFAULT_POINTS.lesson_complete);
  assert.equal(g.pointsFor("lesson_complete", { points: 7, active: true }), 7);
  assert.equal(g.pointsFor("lesson_complete", { points: 7, active: false }), 0);
  assert.equal(g.grantable(10, 0, 0), 10);
  assert.equal(g.grantable(10, 25, 30), 5);
  assert.equal(g.grantable(10, 30, 30), 0);
  assert.equal(g.grantable(0, 0, 0), 0);
  assert.equal(g.capFor("lesson_complete", { dailyCap: 0 }), 0);
  assert.equal(g.capFor("lesson_complete", { dailyCap: 40 }), 40);
  assert.equal(g.ruleProblem({ trigger: "lesson_complete", points: 5, dailyCap: 20 }), null);
  assert.match(
    g.ruleProblem({ trigger: "milestone", points: 5, dailyCap: 20 })!,
    /set on the challenge or milestone/,
  );
  assert.match(
    g.ruleProblem({ trigger: "lesson_complete", points: 5, dailyCap: 2 })!,
    /cannot be lower/,
  );
  const f = { enrolled: true, completed: true, percent: 80, attendanceRate: 90 };
  assert.equal(g.eligibility({ kind: "course_completion", threshold: null }, f).eligible, true);
  assert.equal(
    g.eligibility({ kind: "course_completion", threshold: null }, { ...f, completed: false })
      .eligible,
    false,
  );
  assert.match(g.eligibility({ kind: "grade_at_least", threshold: 85 }, f).reasons[0], /below 85%/);
  assert.equal(
    g.eligibility({ kind: "course_completion", threshold: null }, { ...f, enrolled: false })
      .eligible,
    false,
  );
  assert.equal(g.eligibility(null, f).eligible, false);
});

test("GAM004/005/006/008 challenges, milestones and goals", () => {
  const ok = {
    title: "Read three lessons",
    metric: "lessons_completed",
    target: 3,
    rewardPoints: 10,
    startsAt: NOW,
    endsAt: new Date(NOW.getTime() + 7 * day),
  };
  assert.equal(g.challengeProblem(ok, NOW), null);
  assert.ok(g.challengeProblem({ ...ok, target: 0 }, NOW));
  assert.ok(g.challengeProblem({ ...ok, metric: "x" }, NOW));
  assert.ok(g.challengeProblem({ ...ok, endsAt: NOW }, NOW));
  const c = { startsAt: NOW, endsAt: new Date(NOW.getTime() + day), active: true };
  assert.equal(g.challengeState(c, new Date(NOW.getTime() - 1000)), "upcoming");
  assert.equal(g.challengeState(c, new Date(NOW.getTime() + 1000)), "running");
  assert.equal(g.challengeState(c, new Date(NOW.getTime() + 2 * day)), "ended");
  assert.equal(g.challengeState({ ...c, active: false }, NOW), "closed");
  assert.equal(g.challengeDone(3, 3), true);
  assert.equal(g.challengeDone(2, 3), false);
  const ms = [
    { id: "a", threshold: 3 },
    { id: "b", threshold: 5 },
    { id: "c", threshold: 10 },
  ];
  assert.deepEqual(
    g.newlyReached(ms, 5, new Set(["a"])).map((m) => m.id),
    ["b"],
  );
  assert.equal(
    g.milestoneProblem(
      { kind: "revision", title: "Revise", threshold: 5, rewardPoints: 5 },
      "revision",
    ),
    null,
  );
  assert.match(
    g.milestoneProblem(
      { kind: "competency", title: "Revise", threshold: 5, rewardPoints: 5 },
      "revision",
    )!,
    /revision milestones/,
  );
  assert.deepEqual(g.goalProgress(10, 14, 8), { done: 4, target: 8, pct: 50, achieved: false });
  assert.equal(g.goalProgress(10, 30, 8).pct, 100);
  assert.equal(g.goalProgress(10, 5, 8).done, 0);
  assert.equal(g.goalProblem({ title: "Finish unit", metric: "lessons", target: 5 }, NOW), null);
  assert.ok(
    g.goalProblem(
      { title: "Finish unit", metric: "lessons", target: 5, deadline: D("2020-01-01") },
      NOW,
    ),
  );
});

test("GAM009/015/016 leaderboard shows only opted-in nicknames, hides points unless allowed", () => {
  const rows = [
    { studentId: "1", points: 50, alias: "Zebra", showPoints: true },
    { studentId: "2", points: 40, alias: "Otter", showPoints: false },
    { studentId: "3", points: 30, alias: null, showPoints: true },
  ];
  const r = g.leaderboard(rows, "2");
  assert.equal(r.top[0].name, "Zebra");
  assert.equal(r.top[0].points, 50);
  assert.equal(r.top[1].points, null);
  assert.equal(r.top[1].you, true);
  assert.ok(!JSON.stringify(r).includes("studentId"));
  assert.equal(g.aliasProblem("ab")?.startsWith("A nickname"), true);
  assert.match(g.aliasProblem("Jo me@x.com")!, /email|nickname/);
  assert.equal(g.aliasProblem("Swift Otter"), null);
  const pref = { ...g.DEFAULT_PREF };
  assert.equal(g.shouldCelebrate(pref, true), true);
  assert.equal(g.shouldCelebrate({ ...pref, hideAll: true }, true), false);
  assert.equal(g.shouldCelebrate({ ...pref, muteCelebrations: true }, true), false);
  assert.equal(g.shouldCelebrate(pref, false), false);
});

test("GAM020 config: course settings can switch things off but not override a global off", () => {
  const on = {
    enabled: true,
    pointsEnabled: true,
    streaksEnabled: true,
    challengesEnabled: true,
    leaderboardsEnabled: true,
    celebrationsEnabled: true,
  };
  assert.equal(g.effectiveConfig(null, null).leaderboardsEnabled, false);
  assert.equal(
    g.effectiveConfig({ ...on, enabled: true }, { ...on, enabled: false }).enabled,
    false,
  );
  assert.equal(
    g.effectiveConfig({ ...on, leaderboardsEnabled: false }, on).leaderboardsEnabled,
    false,
  );
  assert.equal(g.configProblem({ scope: "global" }), null);
  assert.ok(g.configProblem({ scope: "nope" }));
});

test("WEL002/010 difficulty and barrier reports are validated", () => {
  assert.equal(
    w.difficultyProblem({
      category: "workload",
      severity: "medium",
      description: "I cannot keep up with the reading.",
    }),
    null,
  );
  assert.ok(
    w.difficultyProblem({
      category: "x",
      severity: "medium",
      description: "I cannot keep up with the reading.",
    }),
  );
  assert.match(
    w.difficultyProblem({ category: "workload", severity: "medium", description: "help" })!,
    /15 characters/,
  );
  assert.match(
    w.barrierProblem({ barrier: "zzz", description: "long enough description here" })!,
    /kind of barrier/,
  );
});

test("WEL003/004/005 resources, week plan and exam countdown", () => {
  assert.equal(
    w.resourceProblem({
      kind: w.RESOURCE_KINDS[0],
      title: "Study better",
      summary: "How to plan your study time",
      url: "https://example.org/x",
    }),
    null,
  );
  assert.match(
    w.resourceProblem({
      kind: w.RESOURCE_KINDS[0],
      title: "Study better",
      summary: "How to plan your study time",
      url: "http://insecure.org",
    })!,
    /https/,
  );
  assert.deepEqual(w.examCountdown(new Date(NOW.getTime() + 10 * day), NOW), {
    daysLeft: 10,
    phase: "revision",
  });
  assert.equal(w.examCountdown(new Date(NOW.getTime() + 3 * day), NOW).phase, "final_week");
  assert.equal(w.examCountdown(new Date(NOW.getTime() + 0.5 * day), NOW).phase, "final_day");
  assert.equal(w.examCountdown(new Date(NOW.getTime() + 40 * day), NOW).phase, "early");
  const plan = w.planWeek(
    [
      { title: "Essay", dueAt: new Date(NOW.getTime() + 2 * day), courseTitle: "BUS", marks: 30 },
      { title: "Quiz", dueAt: new Date(NOW.getTime() + 20 * day), courseTitle: "BUS", marks: 10 },
    ],
    NOW,
  );
  assert.ok(JSON.stringify(plan).includes("Essay"));
  assert.ok(!JSON.stringify(plan).includes("Quiz"), "items due beyond the week are not planned");
});

test("WEL015 guides round-trip and rank for the learner's open difficulties", () => {
  const steps = [
    "Breathe slowly for a minute",
    "Write down what is worrying you",
    "Tell someone you trust",
  ];
  assert.deepEqual(w.guideSteps(w.guideBody(steps)), steps);
  assert.equal(w.guideProblem({ title: "Calm", steps }), null);
  assert.ok(w.guideProblem({ title: "Calm", steps: ["x"] }));
  const ranked = w.rankForStudent(
    [
      { title: "B", tags: ["general"], sortOrder: 1 },
      { title: "A", tags: ["anxiety"], sortOrder: 2 },
    ],
    ["assessment_anxiety"],
  );
  assert.ok(ranked.length === 2 && typeof ranked[0].recommended === "boolean");
});

test("WEL013/016 outcome review and escalation", () => {
  assert.equal(
    w.reviewProblem({
      result: w.REVIEW_RESULTS[0],
      evidence: "Attendance is back to normal.",
      now: NOW,
    }),
    null,
  );
  assert.match(
    w.reviewProblem({ result: "no_change", evidence: "Still missing most sessions.", now: NOW })!,
    /follow-up/,
  );
  assert.equal(w.nextEscalationRole(1), "PROGRAMME_COORDINATOR");
  assert.equal(w.nextEscalationRole(3), "PRINCIPAL");
  assert.equal(w.nextEscalationRole(9), "PRINCIPAL");
  assert.equal(
    w.escalationProblem({
      level: 2,
      reason: "Learner has been absent for three weeks",
      openAtLevel: false,
    }),
    null,
  );
  assert.match(
    w.escalationProblem({
      level: 2,
      reason: "Learner has been absent for three weeks",
      openAtLevel: true,
    })!,
    /already escalated/,
  );
  assert.ok(
    w.escalationProblem({
      level: 4,
      reason: "Learner has been absent for three weeks",
      openAtLevel: false,
    }),
  );
  assert.equal(
    w.autoEscalationDue(
      { status: "open", severity: "high", createdAt: new Date(NOW.getTime() - 3 * day) },
      NOW,
    ),
    true,
  );
  assert.equal(
    w.autoEscalationDue(
      { status: "open", severity: "low", createdAt: new Date(NOW.getTime() - 3 * day) },
      NOW,
    ),
    false,
  );
  assert.equal(
    w.autoEscalationDue(
      { status: "open", severity: "low", createdAt: new Date(NOW.getTime() - 8 * day) },
      NOW,
    ),
    true,
  );
  assert.equal(
    w.autoEscalationDue(
      { status: "resolved", severity: "high", createdAt: new Date(NOW.getTime() - 9 * day) },
      NOW,
    ),
    false,
  );
});

test("WEL009 restricted content is masked; WEL017/018/019 reminders, ratings, workload", () => {
  assert.deepEqual(w.maskedForLevel({ body: "secret", id: 1 }), { body: "[Restricted]", id: 1 });
  assert.equal(w.ratingProblem(w.SUBJECT_KINDS[0], 5), null);
  assert.match(w.ratingProblem(w.SUBJECT_KINDS[0], 6)!, /1 to 5/);
  const sum = w.satisfactionSummary([
    { subjectKind: w.SUBJECT_KINDS[0], rating: 5 },
    { subjectKind: w.SUBJECT_KINDS[0], rating: 3 },
    { subjectKind: w.SUBJECT_KINDS[0], rating: 4 },
  ]);
  assert.equal(sum.responses, 3);
  assert.equal(sum.average, 4);
  assert.equal(sum.satisfiedPct, 66.7);
  const t = w.workloadTable(
    [
      { team: "Counselling", status: "open", createdAt: NOW, closedAt: null },
      {
        team: "Counselling",
        status: "closed",
        createdAt: new Date(NOW.getTime() - 4 * day),
        closedAt: NOW,
      },
    ],
    NOW,
  );
  assert.equal(t.rows[0].received, 2);
  assert.equal(t.rows[0].open, 1);
  assert.equal(t.rows[0].avgDaysToClose, 4);
  assert.match(
    w.reminderProblem({
      kind: w.REMINDER_KINDS[0],
      title: "Check in",
      message: "Talk to counsellor",
      dueAt: new Date(NOW.getTime() - day),
      now: NOW,
    })!,
    /future/,
  );
  assert.equal(
    w.reminderProblem({
      kind: w.REMINDER_KINDS[0],
      title: "Check in",
      message: "Talk to counsellor",
      dueAt: new Date(NOW.getTime() + day),
      now: NOW,
    }),
    null,
  );
});

test("PORT002/008/010/011/013/015 sections, versions, feedback, visibility, shares", () => {
  assert.equal(p.sectionProblem("Evidence", 3), null);
  assert.match(p.sectionProblem("Evidence", 12)!, /at most 12/);
  assert.ok(p.sectionProblem("ab", 0));
  assert.deepEqual(
    p.diffVersions({ title: "A", description: "x" }, { title: "B", description: "x" }),
    [{ field: "title", from: "A", to: "B" }],
  );
  assert.deepEqual(p.changedFields({ title: "A" }, { title: "A" }), []);
  assert.equal(p.feedbackProblem("trainer", "Good use of evidence here.", "praise"), null);
  assert.match(
    p.feedbackProblem("trainer", "Good use of evidence here.", "competent")!,
    /Verdict for trainer/,
  );
  assert.ok(p.feedbackProblem("trainer", "short"));
  const v = {
    level: "private",
    isOwner: false,
    isReviewer: false,
    sharedWithMe: false,
    isClassmate: false,
    isStaffOversight: false,
  };
  assert.equal(p.canViewItem({ ...v, isOwner: true }), true);
  assert.equal(p.canViewItem(v), false);
  assert.equal(p.canViewItem({ ...v, level: "reviewers", isReviewer: true }), true);
  assert.equal(p.canViewItem({ ...v, level: "reviewers", isClassmate: true }), false);
  assert.equal(p.canViewItem({ ...v, level: "course", isClassmate: true }), true);
  assert.equal(p.canViewItem({ ...v, level: "institution" }), true);
  assert.equal(p.canViewItem({ ...v, sharedWithMe: true }), true);
  assert.equal(
    p.canViewItem({ ...v, level: "private", isReviewer: true, isStaffOversight: true }),
    true,
  );
  assert.equal(p.shareProblem({ expiresInDays: 7, itemCount: 2, reviewerIsStaff: true }), null);
  assert.ok(p.shareProblem({ expiresInDays: 90, itemCount: 2, reviewerIsStaff: true }));
  assert.ok(p.shareProblem({ expiresInDays: 7, itemCount: 2, reviewerIsStaff: false }));
  assert.ok(p.shareProblem({ expiresInDays: 7, itemCount: 0, reviewerIsStaff: true }));
  const sh = { expiresAt: new Date(NOW.getTime() + day), revokedAt: null as Date | null };
  assert.equal(p.shareState(sh, NOW), "active");
  assert.equal(p.shareState(sh, new Date(NOW.getTime() + 2 * day)), "expired");
  assert.equal(p.shareState({ ...sh, revokedAt: NOW }, NOW), "revoked");
});

test("PORT014/017/018/019 export, completion, templates, archival", () => {
  const exp = p.exportTable(
    [
      {
        title: "Report",
        category: "work",
        section: "Evidence",
        status: "approved",
        tags: ["a", "b"],
        outcomes: ["LO1"],
        feedback: 2,
        added: NOW,
      },
    ],
    "Amina Otieno",
    NOW,
  );
  assert.equal(exp.title, "Portfolio of Amina Otieno");
  assert.equal(exp.columns.length, 8);
  assert.equal(exp.rows.length, 1);
  const tpl = p.DEFAULT_TEMPLATE;
  assert.equal(p.templateProblem("Standard", tpl), null);
  assert.ok(p.templateProblem("x", tpl));
  assert.ok(p.templateProblem("Standard", [...tpl, { ...tpl[0] }]));
  const c = p.completion({
    template: tpl,
    sections: tpl.map((t) => ({
      title: t.title,
      items: Array.from({ length: t.minItems }, () => ({ reviewStatus: "approved" })),
    })),
    outcomesTotal: 4,
    outcomesCovered: 4,
  });
  assert.equal(c.sectionsDonePct, 100);
  assert.equal(c.overallPct, 100);
  assert.deepEqual(c.missing, []);
  const empty = p.completion({ template: tpl, sections: [], outcomesTotal: 4, outcomesCovered: 0 });
  assert.equal(empty.sectionsDonePct, 0);
  assert.ok(empty.missing.length > 0);
  assert.equal(
    p.archivable({ status: "completed", createdAt: new Date(NOW.getTime() - 400 * day) }, 12, NOW),
    true,
  );
  assert.equal(
    p.archivable(
      { status: "in_progress", createdAt: new Date(NOW.getTime() - 400 * day) },
      12,
      NOW,
    ),
    false,
  );
  assert.equal(
    p.archivable({ status: "completed", createdAt: new Date(NOW.getTime() - 100 * day) }, 12, NOW),
    false,
  );
  assert.ok(p.archiveProblem("no", 0));
  assert.equal(p.archiveProblem("Course completed", 0), null);
});
