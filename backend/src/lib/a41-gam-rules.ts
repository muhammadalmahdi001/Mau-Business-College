// A41 GAM — pure rules for optional gamification: point values and caps, levels, streaks (with one forgiving freeze), challenges, milestones, goals, leaderboards that only show people who opted in, private percentile bands, badge eligibility, anti-abuse signals, configuration and accessibility preferences.
import type { ReportTable } from "./a40-rpt-rules.js";
const day = 86_400_000;
export const TRIGGERS = [
  "lesson_complete",
  "quiz_pass",
  "assignment_submit",
  "assignment_on_time",
  "forum_post",
  "attendance_present",
  "revision_session",
  "streak_day",
  "challenge_complete",
  "milestone",
] as const;
export const DEFAULT_POINTS: Record<string, number> = {
  lesson_complete: 5,
  quiz_pass: 10,
  assignment_submit: 8,
  assignment_on_time: 4,
  forum_post: 2,
  attendance_present: 2,
  revision_session: 6,
  streak_day: 1,
  challenge_complete: 0,
  milestone: 0,
};
export const DEFAULT_DAILY_CAP: Record<string, number> = {
  lesson_complete: 30,
  quiz_pass: 30,
  assignment_submit: 24,
  assignment_on_time: 12,
  forum_post: 6,
  attendance_present: 6,
  revision_session: 18,
  streak_day: 1,
};
export const MAX_RULE_POINTS = 50;
export const ruleProblem = (o: { trigger: string; points: number; dailyCap: number }) =>
  !(TRIGGERS as readonly string[]).includes(o.trigger)
    ? `Trigger must be one of: ${TRIGGERS.join(", ")}.`
    : ["challenge_complete", "milestone"].includes(o.trigger)
      ? "Challenge and milestone points are set on the challenge or milestone itself."
      : !Number.isInteger(o.points) || o.points < 0 || o.points > MAX_RULE_POINTS
        ? `Points per action: 0 to ${MAX_RULE_POINTS}.`
        : !Number.isInteger(o.dailyCap) || o.dailyCap < 0 || o.dailyCap > 500
          ? "Daily cap: 0 (no cap) to 500."
          : o.dailyCap > 0 && o.dailyCap < o.points
            ? "The daily cap cannot be lower than the points for one action."
            : null;
export const pointsFor = (trigger: string, rule?: { points: number; active: boolean } | null) =>
  rule ? (rule.active ? rule.points : 0) : (DEFAULT_POINTS[trigger] ?? 0);
export const capFor = (trigger: string, rule?: { dailyCap: number } | null) =>
  rule && rule.dailyCap > 0 ? rule.dailyCap : rule ? 0 : (DEFAULT_DAILY_CAP[trigger] ?? 0);
export const grantable = (points: number, todaySoFar: number, cap: number) => {
  if (points <= 0) return 0;
  if (cap <= 0) return points;
  return Math.max(0, Math.min(points, cap - todaySoFar));
};
export const LEVELS = [0, 50, 150, 300, 500, 800, 1200, 1700, 2300, 3000];
export function levelOf(total: number) {
  let lv = 1;
  LEVELS.forEach((t, i) => {
    if (total >= t) lv = i + 1;
  });
  const next = LEVELS[lv] ?? null;
  return {
    level: lv,
    floor: LEVELS[lv - 1],
    next,
    toNext: next === null ? 0 : next - total,
    pctToNext:
      next === null ? 100 : Math.round(((total - LEVELS[lv - 1]) / (next - LEVELS[lv - 1])) * 100),
  };
}
// Streaks
export const dayNum = (key: string) => Math.floor(Date.parse(key + "T00:00:00Z") / day);
export function replayStreak(days: string[], today: string) {
  const d = [...new Set(days)].sort();
  let cur = 0,
    longest = 0,
    freezes = 1,
    last: string | null = null;
  for (const k of d) {
    if (!last) cur = 1;
    else {
      const gap = dayNum(k) - dayNum(last);
      if (gap === 1) cur++;
      else if (gap === 2 && freezes > 0) {
        freezes--;
        cur++;
      } else {
        cur = 1;
        freezes = 1;
      }
    }
    if (cur % 7 === 0) freezes = Math.min(2, freezes + 1);
    longest = Math.max(longest, cur);
    last = k;
  }
  const sinceLast = last ? dayNum(today) - dayNum(last) : 99,
    alive = last !== null && (sinceLast <= 1 || (sinceLast === 2 && freezes > 0));
  return {
    current: alive ? cur : 0,
    longest,
    freezesLeft: freezes,
    lastActiveDay: last,
    activeToday: last === today,
    atRisk: alive && sinceLast >= 1 && last !== today,
  };
}
// Challenges
export const METRICS = [
  "lessons_completed",
  "assignments_submitted",
  "forum_posts",
  "points_earned",
  "revision_sessions",
] as const;
export const challengeProblem = (
  o: {
    title: string;
    metric: string;
    target: number;
    rewardPoints: number;
    startsAt: Date;
    endsAt: Date;
  },
  now: Date,
) =>
  o.title.trim().length < 3
    ? "Give the challenge a title."
    : !(METRICS as readonly string[]).includes(o.metric)
      ? `Metric must be one of: ${METRICS.join(", ")}.`
      : !Number.isInteger(o.target) || o.target < 1 || o.target > 1000
        ? "Target: 1 to 1000."
        : !Number.isInteger(o.rewardPoints) || o.rewardPoints < 0 || o.rewardPoints > 100
          ? "Reward: 0 to 100 points."
          : o.endsAt <= o.startsAt
            ? "The end must be after the start."
            : o.endsAt <= now
              ? "The end must be in the future."
              : o.endsAt.getTime() - o.startsAt.getTime() > 120 * day
                ? "A challenge can run at most 120 days."
                : null;
export const challengeState = (c: { startsAt: Date; endsAt: Date; active: boolean }, now: Date) =>
  !c.active ? "closed" : now < c.startsAt ? "upcoming" : now > c.endsAt ? "ended" : "running";
export const challengeDone = (progress: number, target: number) => progress >= target;
// Milestones
export const MILESTONE_KINDS = ["revision", "competency"] as const;
export const milestoneProblem = (
  o: { kind: string; title: string; threshold: number; rewardPoints: number },
  expect: string,
) =>
  o.kind !== expect
    ? `This is for ${expect} milestones.`
    : o.title.trim().length < 3
      ? "Give the milestone a title."
      : !Number.isInteger(o.threshold) || o.threshold < 1 || o.threshold > 500
        ? "Threshold: 1 to 500."
        : !Number.isInteger(o.rewardPoints) || o.rewardPoints < 0 || o.rewardPoints > 100
          ? "Reward: 0 to 100 points."
          : null;
export const newlyReached = (
  ms: { id: string; threshold: number }[],
  count: number,
  already: Set<string>,
) => ms.filter((m) => count >= m.threshold && !already.has(m.id));
// Goals
export const GOAL_METRICS = ["points", "lessons", "streak_days", "assignments"] as const;
export const goalProblem = (
  o: { title: string; metric: string; target: number; deadline?: Date | null },
  now: Date,
) =>
  o.title.trim().length < 3
    ? "Name your goal."
    : !(GOAL_METRICS as readonly string[]).includes(o.metric)
      ? `Goal metric: ${GOAL_METRICS.join(", ")}.`
      : !Number.isInteger(o.target) || o.target < 1 || o.target > 5000
        ? "Target: 1 to 5000."
        : o.deadline && o.deadline <= now
          ? "The deadline must be in the future."
          : null;
export const goalProgress = (baseline: number, current: number, target: number) => {
  const done = Math.max(0, current - baseline);
  return {
    done,
    target,
    pct: Math.min(100, Math.round((done / target) * 100)),
    achieved: done >= target,
  };
};
// Leaderboards and comparison
export const aliasProblem = (a: string) =>
  !/^[A-Za-z][A-Za-z0-9 _-]{2,19}$/.test(a.trim())
    ? "A nickname is 3 to 20 letters, numbers, spaces, _ or -, starting with a letter."
    : /@|\d{6,}/.test(a)
      ? "Do not use an email or ID number as a nickname."
      : null;
export type Board = {
  studentId: string;
  points: number;
  alias: string | null;
  showPoints: boolean;
};
export function leaderboard(rows: Board[], me: string, top = 10) {
  const ranked = [...rows].sort(
    (a, b) => b.points - a.points || (a.alias ?? "").localeCompare(b.alias ?? ""),
  );
  let prev = -1,
    rank = 0;
  const withRank = ranked.map((r, i) => {
    if (r.points !== prev) {
      rank = i + 1;
      prev = r.points;
    }
    return { ...r, rank };
  });
  const mine = withRank.find((r) => r.studentId === me) ?? null;
  return {
    top: withRank
      .slice(0, top)
      .map((r) => ({
        rank: r.rank,
        name: r.alias ?? "Learner",
        points: r.showPoints ? r.points : null,
        you: r.studentId === me,
      })),
    you: mine ? { rank: mine.rank, of: withRank.length } : null,
    participants: withRank.length,
  };
}
export const MIN_COHORT = 5;
export function percentileBand(mine: number, cohort: number[]) {
  if (cohort.length < MIN_COHORT)
    return {
      available: false as const,
      reason: `Comparisons need at least ${MIN_COHORT} learners in the course.`,
    };
  const below = cohort.filter((x) => x < mine).length,
    pct = Math.round((below / cohort.length) * 100);
  const band =
    pct >= 75
      ? "top quarter"
      : pct >= 50
        ? "above the middle"
        : pct >= 25
          ? "around the middle"
          : "building up";
  return {
    available: true as const,
    band,
    cohortSize: cohort.length,
    message: `Your points this month put you in the ${band} of your class.`,
  };
}
// Eligibility
export type Facts = {
  completed: boolean;
  percent: number | null;
  attendanceRate: number | null;
  enrolled: boolean;
};
export function eligibility(c: { kind: string; threshold: number | null } | null, f: Facts) {
  const why: string[] = [];
  if (!c)
    return {
      eligible: false,
      reasons: ["This badge has no criteria; it can only be awarded by hand."],
    };
  if (!f.enrolled) why.push("The learner is not enrolled in the course.");
  if (c.kind === "course_completion" && !f.completed) why.push("The course is not completed.");
  if (c.kind === "grade_at_least") {
    if (f.percent === null) why.push("No grade is recorded yet.");
    else if (f.percent < (c.threshold ?? 101))
      why.push(`Grade ${f.percent}% is below ${c.threshold}%.`);
  }
  if (c.kind === "attendance_at_least") {
    if (f.attendanceRate === null) why.push("No attendance is recorded yet.");
    else if (f.attendanceRate < (c.threshold ?? 101))
      why.push(`Attendance ${f.attendanceRate}% is below ${c.threshold}%.`);
  }
  if (c.kind === "manual") why.push("This badge is awarded by hand only.");
  return { eligible: why.length === 0, reasons: why };
}
// Anti-abuse
export type Ev = { source: string; sourceRef: string; points: number; createdAt: Date };
export function abuseSignals(events: Ev[], now: Date, extra: { forumBodies?: string[] } = {}) {
  const out: { rule: string; detail: Record<string, unknown> }[] = [];
  const hour = events.filter((e) => now.getTime() - e.createdAt.getTime() < 3_600_000);
  const pts = hour.reduce((n, e) => n + e.points, 0);
  if (pts > 150) out.push({ rule: "points_per_hour", detail: { points: pts, limit: 150 } });
  const burst = hour.filter((e) => now.getTime() - e.createdAt.getTime() < 60_000).length;
  if (burst > 12) out.push({ rule: "burst", detail: { events: burst, limit: 12 } });
  const forum = hour.filter((e) => e.source === "forum_post").length;
  if (forum > 8) out.push({ rule: "forum_flood", detail: { posts: forum, limit: 8 } });
  const bodies = (extra.forumBodies ?? []).map((b) => b.trim().toLowerCase());
  const dup = bodies.length - new Set(bodies).size;
  if (dup >= 2) out.push({ rule: "repeated_posts", detail: { duplicates: dup } });
  if (bodies.filter((b) => b.length < 12).length >= 5)
    out.push({
      rule: "very_short_posts",
      detail: { count: bodies.filter((b) => b.length < 12).length },
    });
  return out;
}
export const MIN_FORUM_CHARS = 25;
// Configuration
export const configProblem = (c: { scope: string; settings?: Record<string, unknown> }) =>
  c.scope !== "global" && !/^[a-z0-9]{20,30}$/.test(c.scope)
    ? 'Scope is "global" or a course id.'
    : null;
export const effectiveConfig = (
  course: {
    enabled: boolean;
    pointsEnabled: boolean;
    streaksEnabled: boolean;
    challengesEnabled: boolean;
    leaderboardsEnabled: boolean;
    celebrationsEnabled: boolean;
  } | null,
  global: typeof course,
) => {
  const base = {
    enabled: true,
    pointsEnabled: true,
    streaksEnabled: true,
    challengesEnabled: true,
    leaderboardsEnabled: false,
    celebrationsEnabled: true,
  };
  const g = global ?? base;
  const c = course ?? g;
  return {
    ...c,
    enabled: g.enabled && c.enabled,
    leaderboardsEnabled:
      g.enabled &&
      c.leaderboardsEnabled &&
      (course ? g.leaderboardsEnabled || course.leaderboardsEnabled : g.leaderboardsEnabled),
  };
};
export const DEFAULT_PREF = {
  hideAll: false,
  reduceMotion: false,
  muteCelebrations: false,
  hideLeaderboards: false,
  cooperativeOnly: false,
};
export const shouldCelebrate = (pref: typeof DEFAULT_PREF, cfgOn: boolean) =>
  cfgOn && !pref.hideAll && !pref.muteCelebrations;
export const MAX_NOTES_PER_DAY = 5;
export function analyticsTable(
  o: {
    enrolled: number;
    earners: number;
    totalPoints: number;
    optedIn: number;
    hidAll: number;
    coopOnly: number;
    flags: number;
    challenges: { title: string; joined: number; completed: number }[];
  },
  now: Date,
): ReportTable {
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  const rows: Record<string, unknown>[] = [
    { measure: "Learners enrolled", value: o.enrolled },
    { measure: "Learners who earned points", value: o.earners },
    { measure: "Participation %", value: pct(o.earners, o.enrolled) },
    { measure: "Total points awarded", value: o.totalPoints },
    {
      measure: "Average points per participant",
      value: o.earners ? Math.round(o.totalPoints / o.earners) : 0,
    },
    { measure: "Leaderboard opt-in %", value: pct(o.optedIn, o.enrolled) },
    { measure: "Learners who hide all game features", value: o.hidAll },
    { measure: "Learners using cooperative view only", value: o.coopOnly },
    { measure: "Open anti-abuse flags", value: o.flags },
    ...o.challenges.map((c) => ({
      measure: `Challenge: ${c.title}`,
      value: `${c.completed} of ${c.joined} completed (${pct(c.completed, c.joined)}%)`,
    })),
  ];
  return {
    key: "gamification",
    title: "Gamification analytics",
    generatedAt: now,
    columns: [
      { key: "measure", label: "Measure" },
      { key: "value", label: "Value" },
    ],
    rows,
    note: "Counts only; no learner is named.",
  };
}
