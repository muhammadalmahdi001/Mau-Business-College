// A9 (TRN029/TRN031/TRN028) — the trainer's at-risk list, cohort analytics and per-student view.
// What was wrong:
//  * at-risk walked every enrolment on the unit, withdrawn students and other courses' students included;
//  * "score dropping" compared raw marks between quizzes of different size and printed them with a % sign;
//  * missed deadlines counted unpublished assignments and handed-in drafts as "no submission";
//  * cohort pass rate used a fixed 50 where the institution's pass mark is PASS_MARK_PERCENT (40);
//  * the per-student view accepted any student id, so a trainer could read a student who is not on their course.
// Pure functions, no database imports.
import { PASS_MARK_PERCENT } from "./grade-scale.js";

export const INACTIVE_DAYS = 12;
export const DROP_POINTS = 15;

export const toPercent = (score: number, total: number): number =>
  total > 0 ? (score / total) * 100 : 0;
const r1 = (n: number) => Math.round(n * 10) / 10;

export type RiskStudent = {
  studentId: string;
  userId: string;
  fullName: string;
  lastLoginAt: Date | null;
};
export type RiskAssignment = {
  title: string;
  dueAt: Date;
  status: string;
  submittedBy: ReadonlySet<string>;
};
export type RiskAssessment = {
  totalMarks: number;
  scored: { userId: string; score: number; at: Date | null }[];
};
export type RiskFlag = {
  studentId: string;
  fullName: string;
  signal: "no_login" | "missed_deadline" | "score_dropping";
  detail: string;
};

export function atRiskFlags(
  students: RiskStudent[],
  assignments: RiskAssignment[],
  assessments: RiskAssessment[],
  now: Date,
  inactiveDays: number = INACTIVE_DAYS,
): RiskFlag[] {
  const cutoff = now.getTime() - inactiveDays * 86_400_000; // A25: the institution's risk.thresholds setting, default 12
  const flags: RiskFlag[] = [];
  for (const s of students) {
    if (!s.lastLoginAt || s.lastLoginAt.getTime() < cutoff) {
      flags.push({
        studentId: s.studentId,
        fullName: s.fullName,
        signal: "no_login",
        detail: s.lastLoginAt
          ? `Last active ${s.lastLoginAt.toISOString().slice(0, 10)}`
          : "Never logged in",
      });
    }
    for (const a of assignments) {
      if (
        a.status === "PUBLISHED" &&
        a.dueAt.getTime() < now.getTime() &&
        !a.submittedBy.has(s.userId)
      ) {
        flags.push({
          studentId: s.studentId,
          fullName: s.fullName,
          signal: "missed_deadline",
          detail: `${a.title} was due ${a.dueAt.toISOString().slice(0, 10)}`,
        });
      }
    }
    const results = assessments
      .flatMap((a) =>
        a.scored
          .filter((x) => x.userId === s.userId)
          .map((x) => ({ pct: toPercent(x.score, a.totalMarks), at: x.at?.getTime() ?? 0 })),
      )
      .sort((x, y) => x.at - y.at);
    if (results.length >= 2) {
      const [prev, latest] = results.slice(-2);
      if (latest.pct < prev.pct - DROP_POINTS)
        flags.push({
          studentId: s.studentId,
          fullName: s.fullName,
          signal: "score_dropping",
          detail: `${r1(prev.pct)}% → ${r1(latest.pct)}%`,
        });
    }
  }
  return flags;
}

export type CohortAssessment = {
  assessmentId: string;
  title: string;
  totalMarks: number;
  scores: number[];
};

export function cohortStats(assessments: CohortAssessment[], passMark: number = PASS_MARK_PERCENT) {
  const perAssessment = assessments.map((a) => {
    if (a.scores.length === 0)
      return {
        assessmentId: a.assessmentId,
        title: a.title,
        submissionCount: 0,
        mean: null as number | null,
        passRate: null as number | null,
      };
    const pct = a.scores.map((s) => toPercent(s, a.totalMarks));
    return {
      assessmentId: a.assessmentId,
      title: a.title,
      submissionCount: pct.length,
      mean: r1(pct.reduce((x, y) => x + y, 0) / pct.length),
      passRate: r1((pct.filter((p) => p >= passMark).length / pct.length) * 100),
    };
  });
  const withData = perAssessment.filter((a) => a.mean !== null);
  const avg = (f: (a: (typeof withData)[number]) => number) =>
    withData.length ? r1(withData.reduce((s, a) => s + f(a), 0) / withData.length) : null;
  return {
    perAssessment,
    cohortMean: avg((a) => a.mean!),
    cohortPassRate: avg((a) => a.passRate!),
    passMark,
  };
}

/** A trainer may view a student's performance only if that student is on the course roster (any status). */
export function studentOnRoster(rosterStudentIds: Iterable<string>, studentId: string): boolean {
  for (const id of rosterStudentIds) if (id === studentId) return true;
  return false;
}

/** Completion, recent activity and assignment submission rates over the live roster (withdrawn students are not the denominator). */
export function engagementStats(o: {
  liveUserIds: string[];
  completedUserIds: ReadonlySet<string>;
  lastLogin: ReadonlyMap<string, Date | null>;
  publishedAssignments: { submittedBy: ReadonlySet<string> }[];
  now: Date;
  activeDays?: number;
}) {
  const n = o.liveUserIds.length;
  const since = o.now.getTime() - (o.activeDays ?? 14) * 86_400_000;
  const completed = o.liveUserIds.filter((u) => o.completedUserIds.has(u)).length;
  const active = o.liveUserIds.filter((u) => (o.lastLogin.get(u)?.getTime() ?? 0) >= since).length;
  const possible = n * o.publishedAssignments.length;
  const actual = o.publishedAssignments.reduce(
    (s, a) => s + o.liveUserIds.filter((u) => a.submittedBy.has(u)).length,
    0,
  );
  const pct = (a: number, b: number) => (b > 0 ? r1((a / b) * 100) : null);
  return {
    enrolledCount: n,
    completionRate: pct(completed, n),
    activeInLast14Days: active,
    activeRate: pct(active, n),
    assignmentSubmissionRate: pct(actual, possible),
  };
}
