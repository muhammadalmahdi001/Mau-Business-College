import test from "node:test";
import assert from "node:assert/strict";
import * as rel from "../src/lib/a41-rel-rules.ts";
import * as ana from "../src/lib/a41-ana-rules.ts";
const H = 3_600_000,
  d = (s: string) => new Date(s);

test("REL014 rollout: stage validation and 30-minute soak", () => {
  assert.equal(rel.rolloutProblem("new-gradebook", [5, 25, 100]), null);
  assert.match(rel.rolloutProblem("X", [5, 25])!, /Flag key/);
  assert.match(rel.rolloutProblem("new-gradebook", [50, 25])!, /increase|Stages/);
  assert.match(rel.rolloutProblem("new-gradebook", [100])!, /2 to 8/);
  const base = {
    status: "running",
    currentStage: 0,
    stages: [5, 25, 100],
    stageStartedAt: d("2026-11-01T10:00:00Z"),
  };
  assert.match(rel.canAdvance(base, d("2026-11-01T10:10:00Z"))!, /30 minutes/);
  assert.equal(rel.canAdvance(base, d("2026-11-01T10:31:00Z")), null);
  assert.match(rel.canAdvance({ ...base, status: "halted" }, d("2026-11-02T10:00:00Z"))!, /halted/);
  assert.match(rel.canAdvance({ ...base, currentStage: 2 }, d("2026-11-02T10:00:00Z"))!, /final/);
});

test("REL015 maintenance window: notice, length and overlap", () => {
  const now = d("2026-11-01T08:00:00Z");
  const ok = {
    startsAt: new Date(now.getTime() + 72 * H),
    endsAt: new Date(now.getTime() + 74 * H),
    kind: "planned",
    reason: "Database upgrade",
    owner: "Ict Admin",
  };
  assert.equal(rel.windowProblem(ok, now), null);
  assert.ok(
    rel.windowProblem(
      { ...ok, startsAt: new Date(now.getTime() + 2 * H), endsAt: new Date(now.getTime() + 3 * H) },
      now,
    ),
  );
  assert.equal(
    rel.windowProblem(
      {
        ...ok,
        kind: "emergency",
        startsAt: new Date(now.getTime() + 0.1 * H),
        endsAt: new Date(now.getTime() + 2 * H),
      },
      now,
    ),
    null,
  );
  assert.ok(rel.windowProblem({ ...ok, endsAt: new Date(ok.startsAt.getTime() + 13 * H) }, now));
  assert.ok(rel.windowProblem({ ...ok, reason: "x" }, now));
  assert.equal(
    rel.overlaps(
      { startsAt: d("2026-11-01T10:00:00Z"), endsAt: d("2026-11-01T12:00:00Z") },
      { startsAt: d("2026-11-01T11:00:00Z"), endsAt: d("2026-11-01T13:00:00Z") },
    ),
    true,
  );
  assert.equal(
    rel.overlaps(
      { startsAt: d("2026-11-01T10:00:00Z"), endsAt: d("2026-11-01T12:00:00Z") },
      { startsAt: d("2026-11-01T12:00:00Z"), endsAt: d("2026-11-01T13:00:00Z") },
    ),
    false,
  );
});

test("REL016 downtime notices are due once and only inside their window", () => {
  const w = {
    startsAt: d("2026-11-10T10:00:00Z"),
    endsAt: d("2026-11-10T12:00:00Z"),
    status: "scheduled",
  };
  assert.deepEqual(rel.noticeDue(w, new Set(), d("2026-11-09T09:00:00Z")), []);
  assert.deepEqual(rel.noticeDue(w, new Set(), d("2026-11-09T10:30:00Z")), ["24h"]);
  assert.deepEqual(rel.noticeDue(w, new Set(["24h"]), d("2026-11-09T10:30:00Z")), []);
  assert.ok(rel.noticeDue(w, new Set(), d("2026-11-10T09:10:00Z")).includes("1h"));
  assert.deepEqual(
    rel.noticeDue({ ...w, status: "cancelled" }, new Set(), d("2026-11-09T10:30:00Z")),
    [],
  );
  assert.match(
    rel.noticeText("start", { startsAt: w.startsAt, endsAt: w.endsAt, reason: "Upgrade" }).title,
    /./,
  );
});

test("REL019 dependency bump, risk and moves", () => {
  assert.equal(rel.bumpKind("^1.2.3", "2.0.0"), "major");
  assert.equal(rel.bumpKind("1.2.3", "1.3.0"), "minor");
  assert.equal(rel.bumpKind("1.2.3", "1.2.9"), "patch");
  assert.equal(rel.bumpKind("1.2.3", "1.2.3"), null);
  assert.equal(rel.riskOf("left-pad", "major", false), "high");
  assert.equal(rel.riskOf("left-pad", "major", true), "low");
  assert.equal(rel.riskOf("left-pad", "patch", false), "low");
  assert.match(
    rel.depMoveProblem({ from: "proposed", to: "applied", risk: "low", tested: true })!,
    /cannot become/,
  );
  assert.match(
    rel.depMoveProblem({ from: "testing", to: "approved", risk: "low", tested: false })!,
    /test/,
  );
  assert.equal(
    rel.depMoveProblem({ from: "testing", to: "approved", risk: "low", tested: true }),
    null,
  );
  assert.deepEqual(rel.readDeps({ dependencies: { a: "1" }, devDependencies: { b: "2" } }), {
    a: "1",
    b: "2",
  });
});

test("REL020 incident rollback rules", () => {
  assert.match(
    rel.incidentProblem({
      incidentRef: "",
      reason: "long enough reason here",
      severity: "high",
      currentProduction: true,
    })!,
    /reference/,
  );
  assert.match(
    rel.incidentProblem({
      incidentRef: "INC-1",
      reason: "short",
      severity: "high",
      currentProduction: true,
    })!,
    /15/,
  );
  assert.match(
    rel.incidentProblem({
      incidentRef: "INC-1",
      reason: "long enough reason here",
      severity: "weird",
      currentProduction: true,
    })!,
    /Severity/,
  );
  assert.ok(
    rel.incidentProblem({
      incidentRef: "INC-1",
      reason: "long enough reason here",
      severity: "high",
      currentProduction: false,
    }),
  );
  assert.equal(
    rel.incidentProblem({
      incidentRef: "INC-1",
      reason: "long enough reason here",
      severity: "high",
      currentProduction: true,
    }),
    null,
  );
  assert.ok(
    rel.incidentApprovalProblem({
      requesterId: "a",
      approverId: "a",
      approverRole: "ICT_ADMIN",
      severity: "high",
      status: "requested",
    }),
  );
  assert.equal(
    rel.incidentApprovalProblem({
      requesterId: "a",
      approverId: "b",
      approverRole: "PRINCIPAL",
      severity: "high",
      status: "requested",
    }),
    null,
  );
  assert.ok(
    rel.incidentApprovalProblem({
      requesterId: "a",
      approverId: "b",
      approverRole: "TRAINER",
      severity: "high",
      status: "requested",
    }),
  );
  assert.equal(
    rel.verificationDone({
      version_endpoint_matches_target: true,
      smoke_tests_passed: true,
      error_rate_back_to_normal: true,
      users_informed: true,
    }),
    true,
  );
  assert.equal(rel.verificationDone({ smoke_tests_passed: true }), false);
});

test("ANA009 participation bands, rate and concentration", () => {
  const now = d("2026-11-07T12:00:00Z"),
    p = (u: string, parent: string | null, day: number) => ({
      authorId: u,
      parentId: parent,
      createdAt: new Date(now.getTime() - day * 86_400_000),
      words: 10,
    });
  const posts = [
    p("a", null, 1),
    p("a", "x", 2),
    p("a", "x", 3),
    p("a", null, 4),
    p("a", "x", 5),
    p("a", null, 6),
    p("b", null, 2),
    p("b", "x", 3),
    p("b", "x", 4),
    p("c", null, 1),
    p("z", null, 1),
    p("a", null, 90),
  ];
  const r = ana.participation(posts, ["a", "b", "c", "d"], now, 30);
  assert.equal(r.enrolled, 4);
  assert.equal(r.posts, 10); // z not enrolled, 90-day-old post outside window
  assert.equal(r.participationRate, 75);
  assert.deepEqual(r.bands, { silent: 1, occasional: 1, active: 1, leading: 1 });
  assert.equal(r.rows[0].userId, "a");
  assert.equal(ana.participationBand(0, 0), "silent");
});

test("ANA011 lesson engagement: rates and biggest drop", () => {
  const mk = (id: string, order: number, viewers: number, completions: number) => ({
    id,
    title: id,
    moduleTitle: "M1",
    moduleOrder: 1,
    order,
    contentType: "video",
    durationMins: 10,
    viewers,
    views: viewers * 2,
    completions,
  });
  const r = ana.lessonEngagement([mk("l2", 2, 5, 1), mk("l1", 1, 10, 9), mk("l3", 3, 4, 4)], 10);
  assert.deepEqual(
    r.rows.map((x) => x.lessonId),
    ["l1", "l2", "l3"],
  );
  assert.equal(r.rows[0].viewRate, 100);
  assert.equal(r.rows[0].finishRate, 90);
  assert.equal(r.rows[0].band, "well finished");
  assert.equal(r.rows[1].dropFromPrevious, 50);
  assert.equal(r.biggestDropAt?.lesson, "l2");
  assert.equal(r.rows[1].band, "opened, not finished");
  assert.equal(ana.lessonEngagement([], 0).averageViewRate, 0);
});

test("ANA024 path completion: required vs optional and hardest step", () => {
  const steps = [
    { unitId: "u1", code: "A1", title: "One", order: 1, optional: false },
    { unitId: "u2", code: "A2", title: "Two", order: 2, optional: false },
    { unitId: "u3", code: "A3", title: "Opt", order: 3, optional: true },
  ];
  const en = [
    { studentId: "s1", unitId: "u1", status: "completed" },
    { studentId: "s1", unitId: "u2", status: "completed" },
    { studentId: "s2", unitId: "u1", status: "completed" },
    { studentId: "s2", unitId: "u2", status: "in_progress" },
    { studentId: "s3", unitId: "u1", status: "failed" },
  ];
  const r = ana.pathCompletion(steps, en, [
    { id: "s1", name: "Amina" },
    { id: "s2", name: "Brian" },
    { id: "s3", name: "Cate" },
    { id: "s4", name: "Dan" },
  ]);
  assert.equal(r.completed, 1);
  assert.equal(r.completionRate, 25);
  assert.equal(r.notStarted, 1);
  const by = Object.fromEntries(r.rows.map((x) => [x.student, x]));
  assert.equal(by.Amina.status, "complete");
  assert.equal(by.Brian.progress, 50);
  assert.equal(by.Brian.nextStep, "A2 Two");
  assert.equal(by.Dan.status, "not started");
  assert.equal(r.hardestStep, "A2 Two");
});

test("ANA026 progression bands", () => {
  const en = (status: string, credits = 3) => ({
    status,
    credits,
    semester: "S1",
    finalGrade: null,
  });
  const stu = (id: string, enrolments: ReturnType<typeof en>[]) => ({
    id,
    name: id,
    studentNumber: id,
    intake: "2026",
    programme: "P",
    requiredCredits: 30,
    enrolments,
  });
  const r = ana.progression([
    stu("good", [en("completed"), en("completed"), en("in_progress")]),
    stu("watch", [en("completed"), en("completed"), en("completed"), en("failed")]),
    stu("risk", [en("failed"), en("failed"), en("failed"), en("completed")]),
  ]);
  assert.deepEqual(r.bands, { "on track": 1, watch: 1, "at risk": 1 });
  assert.equal(r.rows[0].student, "risk"); // worst first
  assert.equal(r.rows.find((x) => x.student === "good")!.programmePercent, 20);
  assert.equal(r.rows.find((x) => x.student === "watch")!.creditRate, 75);
});

test("ANA028 intervention outcomes", () => {
  const t = (s: string) => new Date(s),
    mk = (id: string, outcome: string | null, closed: string | null, before = 0, after = 0) => ({
      id,
      courseId: "c",
      status: closed ? "CLOSED" : "OPEN",
      reason: "r",
      outcome,
      createdAt: t("2026-10-01T00:00:00Z"),
      closedAt: closed ? t(closed) : null,
      lessonsBefore: before,
      lessonsAfter: after,
    });
  const items = [
    mk("1", "Improved attendance", "2026-10-11T00:00:00Z", 1, 4),
    mk("2", "Learner withdrew", "2026-10-05T00:00:00Z"),
    mk("3", null, "2026-10-21T00:00:00Z", 2, 5),
    mk("4", "no change", "2026-10-09T00:00:00Z"),
    mk("5", null, null),
  ];
  const r = ana.interventionOutcomes(items, t("2026-11-07T00:00:00Z"));
  assert.equal(r.total, 5);
  assert.equal(r.open, 1);
  assert.equal(r.closed, 4);
  assert.deepEqual(r.byOutcome, {
    improved: 2,
    no_change: 1,
    withdrew: 1,
    referred: 0,
    unresolved: 0,
    open: 1,
  });
  assert.equal(r.improvementRate, 50);
  assert.equal(r.openOver14Days, 1);
  assert.equal(r.oldestOpenDays, 37);
  assert.equal(r.activityBeforeAfter.learnersMeasured, 2);
});

test("ANA037 data-quality scoring and reliability", () => {
  const clean = {
    enrolments: 100,
    enrolmentsWithoutCourse: 0,
    duplicateEnrolments: 0,
    completedWithoutGrade: 0,
    futureDated: 0,
    progressWithoutEnrolment: 0,
    negativeOrOverMarks: 0,
    lessonViewsWithoutLesson: 0,
    studentsWithoutProgramme: 0,
    closedBeforeOpened: 0,
    forumPostsOrphaned: 0,
    completionBeforeEnrolment: 0,
  };
  const c0 = ana.qualityChecks(clean);
  assert.equal(c0.length, 11);
  assert.equal(ana.qualityScore(c0), 100);
  assert.equal(ana.qualityReliable(c0), true);
  const c1 = ana.qualityChecks({ ...clean, duplicateEnrolments: 10, forumPostsOrphaned: 5 });
  assert.ok(ana.qualityScore(c1) < 100);
  assert.equal(ana.qualityReliable(c1), false); // duplicates are high severity
  assert.equal(ana.qualityReliable(ana.qualityChecks({ ...clean, forumPostsOrphaned: 5 })), true); // low severity only
});

test("ANA038 documentation covers every metric with a unique key", () => {
  const keys = ana.METRICS.map((m) => m.key);
  assert.equal(new Set(keys).size, keys.length);
  for (const m of ana.METRICS) {
    assert.ok(m.formula.length > 20 && m.sources.length && m.caveats, m.key);
    assert.ok(ana.metricByKey(m.key));
  }
  assert.equal(ana.metricByKey("nope"), null);
  assert.deepEqual(ana.docCoverage(["participation.rate", "x.y"]), {
    documented: 1,
    missing: ["x.y"],
  });
  for (const f of ["ANA009", "ANA011", "ANA024", "ANA026", "ANA028", "ANA037", "ANA044"])
    assert.ok(
      ana.METRICS.some((m) => m.feature === f),
      f,
    );
});

test("ANA044 retention policy limits and cut-offs", () => {
  const p = ana.retentionPolicy({ search_queries: 60, lesson_views: "bad" as never });
  assert.equal(p.search_queries, 60);
  assert.equal(p.lesson_views, 730);
  assert.equal(ana.retentionProblem(p), null);
  assert.match(ana.retentionProblem({ ...p, search_queries: 10 })!, /at least 30/);
  assert.match(ana.retentionProblem({ ...p, quality_runs: 99999 })!, /3650/);
  const now = d("2026-11-07T00:00:00Z"),
    c = ana.cutoffs(p, now);
  assert.equal(c.search_queries.toISOString().slice(0, 10), "2026-09-08");
  assert.deepEqual(Object.keys(c).sort(), [...ana.RETENTION_SETS].sort());
});
