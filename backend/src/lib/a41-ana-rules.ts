// A41 ANA — pure rules for the eight analytics features: discussion participation, lesson (video) engagement, learning-path completion, progression, intervention outcomes, data-quality checks, metric documentation and retention. No database access here, so every figure can be unit tested.
const DAY = 86_400_000;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const avg = (a: number[]) =>
  a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : 0;
const median = (a: number[]) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y),
    m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round(((s[m - 1] + s[m]) / 2) * 10) / 10;
};
export type Table = {
  key: string;
  title: string;
  columns: { key: string; label: string }[];
  rows: Record<string, unknown>[];
  generatedAt: Date;
  note?: string;
};

/* ANA009 — discussion participation */
export type Post = { authorId: string; parentId: string | null; createdAt: Date; words: number };
export const participationBand = (posts: number, replies: number) =>
  posts === 0
    ? "silent"
    : posts >= 6 && replies >= 2
      ? "leading"
      : posts >= 3
        ? "active"
        : "occasional";
export function participation(posts: Post[], enrolled: string[], now: Date, days: number) {
  const since = now.getTime() - days * DAY,
    inRange = posts.filter((p) => p.createdAt.getTime() >= since && p.createdAt <= now),
    by = new Map<string, Post[]>();
  for (const id of enrolled) by.set(id, []);
  for (const p of inRange) if (by.has(p.authorId)) by.get(p.authorId)!.push(p);
  const rows = [...by.entries()]
    .map(([userId, ps]) => {
      const replies = ps.filter((p) => p.parentId).length;
      return {
        userId,
        posts: ps.length,
        replies,
        startedThreads: ps.length - replies,
        words: ps.reduce((s, p) => s + p.words, 0),
        band: participationBand(ps.length, replies),
      };
    })
    .sort((a, b) => b.posts - a.posts || a.userId.localeCompare(b.userId));
  const bands: Record<string, number> = { silent: 0, occasional: 0, active: 0, leading: 0 };
  for (const r of rows) bands[r.band]++;
  const counts = rows.map((r) => r.posts),
    total = counts.reduce((a, b) => a + b, 0),
    top = [...counts]
      .sort((a, b) => b - a)
      .slice(0, Math.max(1, Math.ceil(rows.length * 0.1)))
      .reduce((a, b) => a + b, 0);
  const weekly = new Map<string, number>();
  for (const p of inRange) {
    const k = new Date(p.createdAt.getTime() - ((p.createdAt.getUTCDay() + 6) % 7) * DAY)
      .toISOString()
      .slice(0, 10);
    weekly.set(k, (weekly.get(k) ?? 0) + 1);
  }
  return {
    enrolled: enrolled.length,
    posts: total,
    participationRate: pct(rows.filter((r) => r.posts > 0).length, rows.length),
    averagePostsPerStudent: avg(counts),
    medianPostsPerStudent: median(counts),
    replyShare: pct(inRange.filter((p) => p.parentId).length, inRange.length),
    topTenPercentShare: pct(top, total),
    bands,
    weekly: [...weekly.entries()].sort().map(([week, n]) => ({ week, posts: n })),
    rows,
  };
}

/* ANA011 — lesson / video engagement. The system records lesson opens and lesson completions, not seconds watched, so "engagement" here means opened and finished. */
export type LessonFacts = {
  id: string;
  title: string;
  moduleTitle: string;
  moduleOrder: number;
  order: number;
  contentType: string;
  durationMins: number | null;
  viewers: number;
  views: number;
  completions: number;
};
export const engagementBand = (viewRate: number, finishRate: number) =>
  viewRate < 30
    ? "rarely opened"
    : finishRate < 40
      ? "opened, not finished"
      : finishRate >= 75
        ? "well finished"
        : "moderate";
export function lessonEngagement(lessons: LessonFacts[], enrolled: number) {
  const sorted = [...lessons].sort((a, b) => a.moduleOrder - b.moduleOrder || a.order - b.order);
  let prev: number | null = null;
  const rows = sorted.map((l) => {
    const viewRate = pct(l.viewers, enrolled),
      finishRate = pct(l.completions, l.viewers),
      drop = prev == null ? 0 : Math.round((prev - viewRate) * 10) / 10;
    prev = viewRate;
    return {
      lessonId: l.id,
      module: l.moduleTitle,
      lesson: l.title,
      type: l.contentType,
      durationMins: l.durationMins,
      viewers: l.viewers,
      views: l.views,
      replaysPerViewer: l.viewers ? Math.round((l.views / l.viewers) * 100) / 100 : 0,
      completions: l.completions,
      viewRate,
      finishRate,
      dropFromPrevious: drop,
      band: engagementBand(viewRate, finishRate),
    };
  });
  const worst =
    [...rows]
      .filter((r) => r.dropFromPrevious > 0)
      .sort((a, b) => b.dropFromPrevious - a.dropFromPrevious)[0] ?? null;
  return {
    lessons: rows.length,
    enrolled,
    averageViewRate: avg(rows.map((r) => r.viewRate)),
    averageFinishRate: avg(rows.map((r) => r.finishRate)),
    biggestDropAt: worst ? { lesson: worst.lesson, drop: worst.dropFromPrevious } : null,
    rows,
  };
}

/* ANA024 — learning-path completion */
export type PathStep = {
  unitId: string;
  code: string;
  title: string;
  order: number;
  optional: boolean;
};
export type PathEnrol = { studentId: string; unitId: string; status: string };
export function pathCompletion(
  steps: PathStep[],
  enrolments: PathEnrol[],
  students: { id: string; name: string }[],
) {
  const required = steps.filter((s) => !s.optional),
    done = new Map<string, Set<string>>(),
    started = new Map<string, Set<string>>();
  for (const e of enrolments) {
    (started.get(e.studentId) ?? started.set(e.studentId, new Set()).get(e.studentId)!).add(
      e.unitId,
    );
    if (e.status === "completed")
      (done.get(e.studentId) ?? done.set(e.studentId, new Set()).get(e.studentId)!).add(e.unitId);
  }
  const rows = students
    .map((s) => {
      const d = done.get(s.id) ?? new Set<string>(),
        reqDone = required.filter((r) => d.has(r.unitId)).length,
        next = required.find((r) => !d.has(r.unitId));
      return {
        studentId: s.id,
        student: s.name,
        requiredDone: reqDone,
        requiredTotal: required.length,
        optionalDone: steps.filter((x) => x.optional && d.has(x.unitId)).length,
        progress: pct(reqDone, required.length),
        status:
          required.length && reqDone === required.length
            ? "complete"
            : (started.get(s.id)?.size ?? 0) === 0
              ? "not started"
              : "in progress",
        nextStep: next ? `${next.code} ${next.title}` : null,
      };
    })
    .sort((a, b) => b.progress - a.progress || a.student.localeCompare(b.student));
  const perStep = steps.map((st) => {
    const took = students.filter((s) => started.get(s.id)?.has(st.unitId)).length,
      fin = students.filter((s) => done.get(s.id)?.has(st.unitId)).length;
    return {
      unitId: st.unitId,
      step: `${st.code} ${st.title}`,
      order: st.order,
      optional: st.optional,
      started: took,
      completed: fin,
      completionRate: pct(fin, students.length),
      passRateOfStarted: pct(fin, took),
    };
  });
  const stuck =
    perStep
      .filter((p) => !p.optional && p.started > 0)
      .sort((a, b) => a.passRateOfStarted - b.passRateOfStarted)[0] ?? null;
  return {
    learners: students.length,
    completed: rows.filter((r) => r.status === "complete").length,
    completionRate: pct(rows.filter((r) => r.status === "complete").length, students.length),
    averageProgress: avg(rows.map((r) => r.progress)),
    notStarted: rows.filter((r) => r.status === "not started").length,
    hardestStep: stuck ? stuck.step : null,
    perStep,
    rows,
  };
}

/* ANA026 — progression */
export type ProgEnrol = {
  status: string;
  credits: number;
  semester: string;
  finalGrade: string | null;
};
export const progressionBand = (o: {
  passedCredits: number;
  attemptedCredits: number;
  failed: number;
  withdrawn: number;
  requiredCredits: number | null;
  termsElapsed: number;
}) => {
  const rate = o.attemptedCredits ? o.passedCredits / o.attemptedCredits : 1;
  return o.failed >= 3 || rate < 0.5
    ? "at risk"
    : o.failed >= 1 || o.withdrawn >= 2 || rate < 0.75
      ? "watch"
      : "on track";
};
export function progression(
  students: {
    id: string;
    name: string;
    studentNumber: string;
    intake: string;
    programme: string;
    requiredCredits: number | null;
    enrolments: ProgEnrol[];
  }[],
) {
  const rows = students
    .map((s) => {
      const done = s.enrolments.filter((e) => e.status === "completed"),
        failed = s.enrolments.filter((e) => e.status === "failed"),
        wd = s.enrolments.filter((e) => e.status === "withdrawn"),
        passed = done.reduce((a, e) => a + e.credits, 0),
        attempted = [...done, ...failed].reduce((a, e) => a + e.credits, 0),
        terms = new Set(s.enrolments.map((e) => e.semester)).size;
      return {
        studentId: s.id,
        studentNumber: s.studentNumber,
        student: s.name,
        programme: s.programme,
        intake: s.intake,
        unitsPassed: done.length,
        unitsFailed: failed.length,
        unitsWithdrawn: wd.length,
        unitsInProgress: s.enrolments.filter((e) => e.status === "in_progress").length,
        creditsPassed: passed,
        creditsAttempted: attempted,
        creditRate: pct(passed, attempted),
        programmePercent: s.requiredCredits ? Math.min(100, pct(passed, s.requiredCredits)) : null,
        band: progressionBand({
          passedCredits: passed,
          attemptedCredits: attempted,
          failed: failed.length,
          withdrawn: wd.length,
          requiredCredits: s.requiredCredits,
          termsElapsed: terms,
        }),
      };
    })
    .sort(
      (a, b) =>
        (({ "at risk": 0, watch: 1, "on track": 2 }) as Record<string, number>)[a.band] -
          ({ "at risk": 0, watch: 1, "on track": 2 } as Record<string, number>)[b.band] ||
        a.student.localeCompare(b.student),
    );
  const bands: Record<string, number> = { "on track": 0, watch: 0, "at risk": 0 };
  for (const r of rows) bands[r.band]++;
  return {
    students: rows.length,
    bands,
    averageCreditRate: avg(rows.map((r) => r.creditRate)),
    rows,
  };
}

/* ANA028 — intervention outcomes */
export type Interv = {
  id: string;
  courseId: string;
  status: string;
  reason: string;
  outcome: string | null;
  createdAt: Date;
  closedAt: Date | null;
  lessonsBefore: number;
  lessonsAfter: number;
};
export const OUTCOMES = ["improved", "no_change", "withdrew", "referred", "unresolved"] as const;
export const outcomeOf = (i: Interv): string => {
  const o = (i.outcome ?? "").toLowerCase();
  if (!i.closedAt) return "open";
  if (/withdr|left|dropped/.test(o)) return "withdrew";
  if (/refer/.test(o)) return "referred";
  if (/improv|resolved|back on track|passed|recover/.test(o)) return "improved";
  if (/no change|unchanged|none/.test(o)) return "no_change";
  return i.lessonsAfter > i.lessonsBefore ? "improved" : "unresolved";
};
export function interventionOutcomes(items: Interv[], now: Date) {
  const closed = items.filter((i) => i.closedAt),
    by: Record<string, number> = {
      improved: 0,
      no_change: 0,
      withdrew: 0,
      referred: 0,
      unresolved: 0,
      open: 0,
    };
  for (const i of items) by[outcomeOf(i)]++;
  const days = closed.map((i) => (i.closedAt!.getTime() - i.createdAt.getTime()) / DAY),
    openAges = items
      .filter((i) => !i.closedAt)
      .map((i) => (now.getTime() - i.createdAt.getTime()) / DAY);
  const withActivity = closed.filter((i) => i.lessonsAfter + i.lessonsBefore > 0);
  return {
    total: items.length,
    open: by.open,
    closed: closed.length,
    byOutcome: by,
    improvementRate: pct(by.improved, closed.length),
    medianDaysToClose: median(days.map((d) => Math.round(d * 10) / 10)),
    openOver14Days: openAges.filter((d) => d > 14).length,
    oldestOpenDays: openAges.length ? Math.round(Math.max(...openAges)) : 0,
    activityBeforeAfter: {
      learnersMeasured: withActivity.length,
      avgLessonsBefore: avg(withActivity.map((i) => i.lessonsBefore)),
      avgLessonsAfter: avg(withActivity.map((i) => i.lessonsAfter)),
    },
    note: "Activity compares lessons completed in the 14 days before an intervention opened with the 14 days after it closed. It shows association, not cause.",
  };
}

/* ANA037 — data-quality checks on the data analytics reads */
export type QFacts = {
  enrolments: number;
  enrolmentsWithoutCourse: number;
  duplicateEnrolments: number;
  completedWithoutGrade: number;
  futureDated: number;
  progressWithoutEnrolment: number;
  negativeOrOverMarks: number;
  lessonViewsWithoutLesson: number;
  studentsWithoutProgramme: number;
  closedBeforeOpened: number;
  forumPostsOrphaned: number;
  completionBeforeEnrolment: number;
};
export type QCheck = {
  code: string;
  label: string;
  affected: number;
  of: number;
  severity: "high" | "medium" | "low";
  effect: string;
};
export function qualityChecks(f: QFacts): QCheck[] {
  const c = (
    code: string,
    label: string,
    affected: number,
    of: number,
    severity: QCheck["severity"],
    effect: string,
  ): QCheck => ({ code, label, affected, of, severity, effect });
  return [
    c(
      "ENR_NO_COURSE",
      "Enrolments not linked to a course",
      f.enrolmentsWithoutCourse,
      f.enrolments,
      "medium",
      "Left out of every course-level report.",
    ),
    c(
      "ENR_DUPLICATE",
      "Duplicate enrolments for the same unit and semester",
      f.duplicateEnrolments,
      f.enrolments,
      "high",
      "Inflates enrolment counts and lowers completion rates.",
    ),
    c(
      "COMPLETE_NO_GRADE",
      "Completed enrolments with no final grade",
      f.completedWithoutGrade,
      f.enrolments,
      "high",
      "Counted as passed in progression but missing from grade analytics.",
    ),
    c(
      "FUTURE_DATED",
      "Records dated in the future",
      f.futureDated,
      f.enrolments,
      "medium",
      "Distorts trends and recent-activity windows.",
    ),
    c(
      "PROGRESS_NO_ENROL",
      "Lesson completions by learners not enrolled in that course",
      f.progressWithoutEnrolment,
      Math.max(f.enrolments, 1),
      "low",
      "Progress counted against the wrong cohort.",
    ),
    c(
      "MARKS_OUT_OF_RANGE",
      "Marks below zero or above the maximum",
      f.negativeOrOverMarks,
      Math.max(f.enrolments, 1),
      "high",
      "Breaks averages and distributions.",
    ),
    c(
      "VIEW_NO_LESSON",
      "Lesson views pointing at a deleted lesson",
      f.lessonViewsWithoutLesson,
      Math.max(f.enrolments, 1),
      "low",
      "Engagement totals include content that no longer exists.",
    ),
    c(
      "STUDENT_NO_PROGRAMME",
      "Learners with no programme",
      f.studentsWithoutProgramme,
      Math.max(f.enrolments, 1),
      "high",
      "Missing from programme-level reports.",
    ),
    c(
      "CLOSE_BEFORE_OPEN",
      "Interventions closed before they opened",
      f.closedBeforeOpened,
      Math.max(f.enrolments, 1),
      "medium",
      "Gives negative time-to-close.",
    ),
    c(
      "POST_ORPHAN",
      "Replies whose parent post is missing",
      f.forumPostsOrphaned,
      Math.max(f.enrolments, 1),
      "low",
      "Reply counts are right but threads break.",
    ),
    c(
      "COMPLETE_BEFORE_ENROL",
      "Lessons completed before the learner enrolled",
      f.completionBeforeEnrolment,
      Math.max(f.enrolments, 1),
      "medium",
      "Suggests imported or back-dated progress.",
    ),
  ];
}
export const qualityScore = (checks: QCheck[]) => {
  const w = { high: 3, medium: 2, low: 1 },
    penalty = checks.reduce(
      (s, c) => s + (c.of ? Math.min(1, c.affected / c.of) * w[c.severity] : 0),
      0,
    ),
    max = checks.reduce((s, c) => s + w[c.severity], 0);
  return Math.max(0, Math.round((1 - penalty / (max || 1)) * 1000) / 10);
};
export const qualityReliable = (checks: QCheck[]) =>
  !checks.some((c) => c.severity === "high" && c.affected > 0);

/* ANA038 — documentation of every analytics calculation, kept next to the code that produces the numbers */
export type MetricDoc = {
  key: string;
  name: string;
  feature: string;
  formula: string;
  sources: string[];
  windows: string;
  exclusions: string;
  caveats: string;
};
export const METRICS: MetricDoc[] = [
  {
    key: "participation.rate",
    name: "Discussion participation rate",
    feature: "ANA009",
    formula: "learners with at least 1 post in the window ÷ learners enrolled in the course × 100",
    sources: ["ForumPost", "Forum", "Enrollment"],
    windows: "Last N days (default 30), posts created on or before now",
    exclusions: "Posts by staff or by people not enrolled",
    caveats: "Counts posts, not quality. Replies are posts with a parent.",
  },
  {
    key: "participation.band",
    name: "Participation band",
    feature: "ANA009",
    formula:
      "silent = 0 posts; occasional = 1–2; active = 3–5; leading = 6+ with at least 2 replies",
    sources: ["ForumPost"],
    windows: "Same as the report window",
    exclusions: "None",
    caveats: "Bands describe volume only.",
  },
  {
    key: "engagement.viewRate",
    name: "Lesson view rate",
    feature: "ANA011",
    formula: "distinct learners who opened the lesson ÷ learners enrolled × 100",
    sources: ["LessonView", "Enrollment", "Lesson"],
    windows: "All time for the course",
    exclusions: "Views by staff",
    caveats:
      "The system records opens, not seconds watched, so it cannot show how much of a video was seen.",
  },
  {
    key: "engagement.finishRate",
    name: "Lesson finish rate",
    feature: "ANA011",
    formula: "learners who marked the lesson complete ÷ distinct learners who opened it × 100",
    sources: ["LessonProgress", "LessonView"],
    windows: "All time for the course",
    exclusions: "Completions with no recorded view are counted as viewers",
    caveats: "Completion is learner-marked.",
  },
  {
    key: "engagement.drop",
    name: "Drop from previous lesson",
    feature: "ANA011",
    formula: "view rate of the previous lesson − view rate of this lesson, in course order",
    sources: ["LessonView"],
    windows: "All time",
    exclusions: "First lesson (0)",
    caveats: "Optional lessons can look like drops.",
  },
  {
    key: "path.progress",
    name: "Learning-path progress",
    feature: "ANA024",
    formula: "required path units with status completed ÷ required path units × 100",
    sources: ["LearningPathStep", "Enrollment"],
    windows: "All enrolments",
    exclusions: "Optional steps are reported but not counted in progress",
    caveats: "A unit counts once however many times it was taken.",
  },
  {
    key: "path.completionRate",
    name: "Path completion rate",
    feature: "ANA024",
    formula: "learners with all required steps completed ÷ learners in the programme × 100",
    sources: ["LearningPath", "Student", "Enrollment"],
    windows: "All time",
    exclusions: "Learners with withdrawn or suspended academic status",
    caveats: "Includes learners who have not started.",
  },
  {
    key: "progression.creditRate",
    name: "Credit pass rate",
    feature: "ANA026",
    formula: "credits of completed units ÷ credits of completed and failed units × 100",
    sources: ["Enrollment", "Unit"],
    windows: "All enrolments",
    exclusions: "In-progress and withdrawn units",
    caveats: "Unit credit hours are used when the enrolment has no recorded credits.",
  },
  {
    key: "progression.band",
    name: "Progression band",
    feature: "ANA026",
    formula:
      "at risk: 3+ failed units or credit rate under 50%; watch: any failed unit, 2+ withdrawals or rate under 75%; otherwise on track",
    sources: ["Enrollment"],
    windows: "All enrolments",
    exclusions: "None",
    caveats: "A prompt to look, not a decision about a learner.",
  },
  {
    key: "intervention.improvementRate",
    name: "Intervention improvement rate",
    feature: "ANA028",
    formula: "closed interventions with outcome improved ÷ closed interventions × 100",
    sources: ["SupportIntervention"],
    windows: "Opened in the window",
    exclusions: "Open interventions",
    caveats:
      "Outcome wording is read from the recorded outcome; when empty, more lessons completed after than before counts as improved.",
  },
  {
    key: "intervention.activity",
    name: "Activity before and after",
    feature: "ANA028",
    formula:
      "lessons completed in the 14 days before opening vs the 14 days after closing, averaged per learner",
    sources: ["LessonProgress"],
    windows: "14 days either side",
    exclusions: "Interventions with no activity in either period",
    caveats: "Association only.",
  },
  {
    key: "quality.score",
    name: "Data-quality score",
    feature: "ANA037",
    formula: "100 − weighted share of affected rows across 11 checks (high 3, medium 2, low 1)",
    sources: [
      "Enrollment",
      "LessonProgress",
      "LessonView",
      "Student",
      "ForumPost",
      "SupportIntervention",
    ],
    windows: "Live at time of run",
    exclusions: "None",
    caveats: "Analytics are marked unreliable while any high-severity check has affected rows.",
  },
  {
    key: "retention.cutoff",
    name: "Retention cut-off",
    feature: "ANA044",
    formula: "now − retention days for each data set",
    sources: [
      "LessonView",
      "MaterialDownload",
      "SearchQueryLog",
      "SearchHealthCheck",
      "DataQualityRun",
    ],
    windows: "Per policy",
    exclusions: "Records with legal holds are never listed",
    caveats: "Aggregated figures already shown in saved reports are not recalculated.",
  },
];
export const metricByKey = (k: string) => METRICS.find((m) => m.key === k) ?? null;
export const docCoverage = (implemented: string[]) => ({
  documented: implemented.filter((k) => metricByKey(k)).length,
  missing: implemented.filter((k) => !metricByKey(k)),
});

/* ANA044 — retention */
export const RETENTION_SETS = [
  "lesson_views",
  "material_downloads",
  "search_queries",
  "search_health",
  "quality_runs",
] as const;
export const RETENTION_DEFAULTS: Record<(typeof RETENTION_SETS)[number], number> = {
  lesson_views: 730,
  material_downloads: 730,
  search_queries: 90,
  search_health: 30,
  quality_runs: 365,
};
export const RETENTION_MIN: Record<(typeof RETENTION_SETS)[number], number> = {
  lesson_views: 365,
  material_downloads: 180,
  search_queries: 30,
  search_health: 7,
  quality_runs: 90,
};
export function retentionPolicy(overrides: Record<string, unknown> = {}) {
  const out: Record<string, number> = { ...RETENTION_DEFAULTS };
  for (const k of RETENTION_SETS) {
    const v = overrides[k];
    if (typeof v === "number" && Number.isInteger(v)) out[k] = v;
  }
  return out;
}
export const retentionProblem = (policy: Record<string, number>) => {
  for (const k of RETENTION_SETS) {
    const v = policy[k];
    if (!Number.isInteger(v) || v < RETENTION_MIN[k])
      return `${k.replace("_", " ")} must be kept for at least ${RETENTION_MIN[k]} days.`;
    if (v > 3650) return `${k.replace("_", " ")} cannot be kept longer than 3650 days.`;
  }
  return null;
};
export const cutoffs = (policy: Record<string, number>, now: Date) =>
  Object.fromEntries(
    RETENTION_SETS.map((k) => [k, new Date(now.getTime() - policy[k] * DAY)]),
  ) as Record<(typeof RETENTION_SETS)[number], Date>;
