// A17 (ANA001-004, 006, 008, 013-017, 023, 025, 027, 034, 036, 042; RPT002-006, 009, 010, 013-016, 029, 033, 034, 038, 039)
// One definition of every course report, so the screen, the CSV download, the saved template and the scheduled
// delivery all show the same numbers. Pure: no database, no Express.
//
// What was wrong before:
//  * the report builder only knew four institution tables (students, invoices, compliance, research); no learning report
//    (progress, submissions, quizzes, attendance, inactivity, at-risk, grade spread) could be saved, scheduled or exported;
//  * a saved report stored `filters` and then ignored them when it ran;
//  * every signed-in user, students included, could list every saved report and subscribe to it;
//  * a report could not be exported without student names, and small groups were never held back;
//  * per-unit reads (enrolments by unit) mixed the classes of different sections of the same unit.
import { PASS_MARK_PERCENT, percentToLetterGrade } from "./grade-scale.js";
import { attendanceRate, type StoredRecord } from "./attendance-rules.js";
import { MIN_GROUP_SIZE, groupLargeEnough } from "./anonymity-rules.js";
import { percentOf } from "./course-progress.js";
import { scoreStats } from "./score-stats.js";
import { INACTIVE_DAYS, toPercent } from "./trainer-insights.js";
import type { CsvCell } from "./csv-export.js";

const DAY = 86_400_000;
const r1 = (n: number) => Math.round(n * 10) / 10;

// ---- catalogue -----------------------------------------------------------------------------------------------

export const COURSE_REPORT_KEYS = [
  "course-progress",
  "enrolment",
  "course-completion",
  "assignment-submissions",
  "quiz-performance",
  "grade-distribution",
  "attendance",
  "inactivity",
  "missing-work",
  "at-risk",
  "competency",
  "interventions",
  "trainer-activity",
  "learning-difficulty",
] as const;
export type CourseReportKey = (typeof COURSE_REPORT_KEYS)[number];

export type ReportDef = {
  key: CourseReportKey;
  label: string;
  description: string;
  /** Checklist rows this report answers. */ codes: string[];
  /** A column listing people by name; hidden or pseudonymised when the report is anonymised. */ personal: boolean;
};

export const REPORT_CATALOGUE: ReportDef[] = [
  {
    key: "course-progress",
    label: "Course progress",
    description: "Lessons completed, time on task and last activity for each learner.",
    codes: ["ANA001", "ANA002", "RPT003"],
    personal: true,
  },
  {
    key: "enrolment",
    label: "Enrolment",
    description: "Class list with enrolment status and counts by status.",
    codes: ["RPT004"],
    personal: true,
  },
  {
    key: "course-completion",
    label: "Course completion",
    description: "Who has completed, who is still working, and final grades.",
    codes: ["RPT013"],
    personal: true,
  },
  {
    key: "assignment-submissions",
    label: "Assignment submissions",
    description: "For each assignment: submitted, late, missing, graded and average mark.",
    codes: ["ANA003", "RPT005"],
    personal: false,
  },
  {
    key: "quiz-performance",
    label: "Quiz and assessment performance",
    description: "Average, pass rate and trend of every marked assessment.",
    codes: ["ANA004", "ANA017", "RPT006"],
    personal: false,
  },
  {
    key: "grade-distribution",
    label: "Grade distribution",
    description: "How the class marks spread across the grade bands.",
    codes: ["ANA023"],
    personal: false,
  },
  {
    key: "attendance",
    label: "Attendance",
    description: "Attendance percentage for each learner with the low-attendance band.",
    codes: ["ANA008", "RPT009"],
    personal: true,
  },
  {
    key: "inactivity",
    label: "Inactive learners",
    description: "Learners with no recent activity.",
    codes: ["ANA015", "RPT014"],
    personal: true,
  },
  {
    key: "missing-work",
    label: "Missing work",
    description: "Published assignments past their deadline with no hand-in.",
    codes: ["ANA014"],
    personal: true,
  },
  {
    key: "at-risk",
    label: "At-risk learners",
    description:
      "Learners flagged for inactivity, missing work, low attendance or a falling score.",
    codes: ["ANA013", "RPT015"],
    personal: true,
  },
  {
    key: "competency",
    label: "Competency achievement",
    description: "Competent learners per competency and the gaps.",
    codes: ["ANA006", "ANA025", "RPT010"],
    personal: false,
  },
  {
    key: "interventions",
    label: "Learning-support interventions",
    description: "Interventions opened for learners and how they ended.",
    codes: ["ANA027", "RPT016"],
    personal: true,
  },
  {
    key: "trainer-activity",
    label: "Trainer activity",
    description: "Lessons published, assignments marked and marking turnaround.",
    codes: ["RPT002", "ANA020"],
    personal: false,
  },
  {
    key: "learning-difficulty",
    label: "Learning difficulty indicators",
    description: "Lessons few learners finish and assessments most learners fail.",
    codes: ["ANA016"],
    personal: false,
  },
];

export const reportDef = (key: string): ReportDef | null =>
  REPORT_CATALOGUE.find((r) => r.key === key) ?? null;
export const isCourseReportKey = (k: unknown): k is CourseReportKey =>
  typeof k === "string" && (COURSE_REPORT_KEYS as readonly string[]).includes(k);

/** Saved reports keep `entity` as free text; a course report is stored as "course:<key>". */
export const courseEntity = (key: CourseReportKey) => `course:${key}`;
export function parseEntity(entity: string): CourseReportKey | null {
  return entity.startsWith("course:") && isCourseReportKey(entity.slice(7))
    ? (entity.slice(7) as CourseReportKey)
    : null;
}

// ---- output shape ----------------------------------------------------------------------------------------------

export type ReportRow = Record<string, CsvCell>;
export type ReportOut = { columns: string[]; rows: ReportRow[]; summary: Record<string, CsvCell> };

export type Person = { studentId: string; userId: string; fullName: string; studentNumber: string };

// ---- inputs (plain arrays the service loads) ---------------------------------------------------------------------

export type Lesson = { id: string; title: string; published: boolean };
export type ProgressIn = {
  people: Person[];
  lessons: Lesson[];
  completed: { studentId: string; lessonId: string }[];
  seconds: { studentId: string; seconds: number; at: Date }[];
  lastLogin: ReadonlyMap<string, Date | null>;
  now: Date;
  windowDays?: number;
};

/** ANA001, ANA002, RPT003 — one row per person on the class list. Completions of unpublished lessons do not count and nobody exceeds 100%. */
export function courseProgress(i: ProgressIn): ReportOut {
  const days = i.windowDays ?? 30;
  const since = i.now.getTime() - days * DAY;
  const published = new Set(i.lessons.filter((l) => l.published).map((l) => l.id));
  const rows = i.people.map((p) => {
    const done = new Set(
      i.completed
        .filter((c) => c.studentId === p.studentId && published.has(c.lessonId))
        .map((c) => c.lessonId),
    ).size;
    const secs = i.seconds
      .filter((s) => s.studentId === p.studentId && s.at.getTime() >= since)
      .reduce((a, s) => a + s.seconds, 0);
    const last = i.lastLogin.get(p.userId) ?? null;
    return {
      "Student number": p.studentNumber,
      Name: p.fullName,
      "Lessons completed": done,
      "Lessons in course": published.size,
      "Progress %": percentOf(done, published.size),
      [`Minutes (last ${days} days)`]: Math.round(secs / 60),
      "Last active": last ? last.toISOString().slice(0, 10) : null,
    } as ReportRow;
  });
  rows.sort(
    (a, b) =>
      Number(a["Progress %"] ?? -1) - Number(b["Progress %"] ?? -1) ||
      String(a.Name).localeCompare(String(b.Name)),
  );
  const pct = rows.map((r) => r["Progress %"]).filter((v): v is number => typeof v === "number");
  return {
    columns: Object.keys(
      rows[0] ?? {
        "Student number": 0,
        Name: 0,
        "Lessons completed": 0,
        "Lessons in course": 0,
        "Progress %": 0,
        [`Minutes (last ${days} days)`]: 0,
        "Last active": 0,
      },
    ),
    rows,
    summary: {
      learners: rows.length,
      lessonsInCourse: published.size,
      averageProgressPercent: pct.length ? r1(pct.reduce((a, b) => a + b, 0) / pct.length) : null,
      completedAll: pct.filter((p) => p >= 100).length,
    },
  };
}

export type EnrolIn = {
  people: (Person & { status: string; semester: string; finalGrade: string | null })[];
};
const STATUSES = ["in_progress", "completed", "failed", "withdrawn"];

/** RPT004 — withdrawn students ARE listed here (it is an enrolment record), unlike the performance reports. */
export function enrolmentReport(i: EnrolIn): ReportOut {
  const rows = i.people.map(
    (p) =>
      ({
        "Student number": p.studentNumber,
        Name: p.fullName,
        Semester: p.semester,
        Status: p.status,
        "Final grade": p.finalGrade,
      }) as ReportRow,
  );
  rows.sort(
    (a, b) =>
      String(a.Status).localeCompare(String(b.Status)) ||
      String(a.Name).localeCompare(String(b.Name)),
  );
  const summary: Record<string, CsvCell> = { total: rows.length };
  for (const s of STATUSES) summary[s] = i.people.filter((p) => p.status === s).length;
  return {
    columns: ["Student number", "Name", "Semester", "Status", "Final grade"],
    rows,
    summary,
  };
}

/** RPT013 — completion: only people still on the class; completion rate over those. */
export function completionReport(i: EnrolIn): ReportOut {
  const live = i.people.filter((p) => p.status !== "withdrawn");
  const rows = live.map(
    (p) =>
      ({
        "Student number": p.studentNumber,
        Name: p.fullName,
        Status:
          p.status === "completed"
            ? "Completed"
            : p.status === "failed"
              ? "Not completed (failed)"
              : "In progress",
        "Final grade": p.finalGrade,
      }) as ReportRow,
  );
  rows.sort(
    (a, b) =>
      String(a.Status).localeCompare(String(b.Status)) ||
      String(a.Name).localeCompare(String(b.Name)),
  );
  const done = live.filter((p) => p.status === "completed").length;
  return {
    columns: ["Student number", "Name", "Status", "Final grade"],
    rows,
    summary: {
      onClass: live.length,
      completed: done,
      completionRatePercent: percentOf(done, live.length),
      failed: live.filter((p) => p.status === "failed").length,
    },
  };
}

export type AssignmentIn = {
  assignments: { id: string; title: string; dueAt: Date; totalMarks: number; status: string }[];
  /** Hand-ins by people on the class, drafts already removed. */
  submissions: {
    assignmentId: string;
    userId: string;
    isLate: boolean;
    score: number | null;
    submittedAt: Date;
  }[];
  liveUserIds: string[];
  now: Date;
};

/** ANA003, RPT005 — expected = people on the class; "missing" only counts after the deadline; drafts are not hand-ins. */
export function assignmentSubmissions(i: AssignmentIn): ReportOut {
  const live = new Set(i.liveUserIds);
  const rows = i.assignments
    .filter((a) => a.status === "PUBLISHED")
    .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime())
    .map((a) => {
      const subs = new Map<string, AssignmentIn["submissions"][number]>();
      for (const s of i.submissions)
        if (s.assignmentId === a.id && live.has(s.userId)) subs.set(s.userId, s); // one per person
      const list = [...subs.values()];
      const graded = list.filter((s) => s.score !== null);
      const pastDue = a.dueAt.getTime() < i.now.getTime();
      const pct = graded.map((s) => toPercent(s.score!, a.totalMarks));
      return {
        Assignment: a.title,
        Due: a.dueAt.toISOString().slice(0, 10),
        Expected: live.size,
        Submitted: list.length,
        Late: list.filter((s) => s.isLate).length,
        Missing: pastDue ? live.size - list.length : null,
        Graded: graded.length,
        "Submitted %": percentOf(list.length, live.size),
        "Average %": pct.length ? r1(pct.reduce((x, y) => x + y, 0) / pct.length) : null,
      } as ReportRow;
    });
  const exp = rows.reduce((a, r) => a + Number(r.Expected), 0),
    sub = rows.reduce((a, r) => a + Number(r.Submitted), 0);
  return {
    columns: [
      "Assignment",
      "Due",
      "Expected",
      "Submitted",
      "Late",
      "Missing",
      "Graded",
      "Submitted %",
      "Average %",
    ],
    rows,
    summary: {
      assignments: rows.length,
      overallSubmittedPercent: percentOf(sub, exp),
      totalLate: rows.reduce((a, r) => a + Number(r.Late), 0),
    },
  };
}

export type AssessmentIn = {
  assessments: {
    id: string;
    title: string;
    totalMarks: number;
    passMark: number | null;
    at: Date | null;
    scores: number[];
  }[];
};

/** ANA004, ANA017, RPT006 — oldest first so the trend column compares with the one before. Pass mark: the assessment's own, else the institution's. */
export function quizPerformance(i: AssessmentIn): ReportOut {
  const ordered = [...i.assessments].sort(
    (a, b) => (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0) || a.title.localeCompare(b.title),
  );
  let prev: number | null = null;
  const rows = ordered.map((a) => {
    const pcts = a.scores.map((s) => toPercent(s, a.totalMarks));
    const st = scoreStats(pcts, a.passMark ?? PASS_MARK_PERCENT);
    const trend = prev !== null && st.mean !== null ? r1(st.mean - prev) : null;
    if (st.mean !== null) prev = st.mean;
    return {
      Assessment: a.title,
      Date: a.at ? a.at.toISOString().slice(0, 10) : null,
      Marked: st.n,
      "Average %": st.mean,
      "Median %": st.median,
      "Lowest %": st.min,
      "Highest %": st.max,
      "Pass rate %": st.passRatePercent,
      "Change vs previous (points)": trend,
    } as ReportRow;
  });
  const means = rows.map((r) => r["Average %"]).filter((v): v is number => typeof v === "number");
  return {
    columns: [
      "Assessment",
      "Date",
      "Marked",
      "Average %",
      "Median %",
      "Lowest %",
      "Highest %",
      "Pass rate %",
      "Change vs previous (points)",
    ],
    rows,
    summary: {
      assessments: rows.length,
      averageOfAverages: means.length ? r1(means.reduce((a, b) => a + b, 0) / means.length) : null,
    },
  };
}

/** ANA023 — one final percentage per learner, spread over the letter bands. */
export function gradeDistribution(percents: number[]): ReportOut {
  const bands = ["A", "B", "C", "D", "E"];
  const count = new Map(bands.map((b) => [b, 0]));
  for (const p of percents)
    if (Number.isFinite(p))
      count.set(percentToLetterGrade(p), (count.get(percentToLetterGrade(p)) ?? 0) + 1);
  const n = [...count.values()].reduce((a, b) => a + b, 0);
  const st = scoreStats(percents, PASS_MARK_PERCENT);
  return {
    columns: ["Grade", "Learners", "Share %"],
    rows: bands.map(
      (b) =>
        ({
          Grade: b,
          Learners: count.get(b) ?? 0,
          "Share %": percentOf(count.get(b) ?? 0, n),
        }) as ReportRow,
    ),
    summary: { graded: n, mean: st.mean, median: st.median, passRatePercent: st.passRatePercent },
  };
}

export type AttendanceIn = {
  people: Person[];
  rows: ({ studentId: string; sessionDate: Date } & StoredRecord)[];
};

/** ANA008, RPT009 — uses the one attendance percentage (excused sessions are not held against a learner). */
export function attendanceReport(i: AttendanceIn): ReportOut {
  const rows = i.people.map((p) => {
    const rate = attendanceRate(i.rows.filter((r) => r.studentId === p.studentId));
    return {
      "Student number": p.studentNumber,
      Name: p.fullName,
      Sessions: rate.sessions,
      Present: rate.present,
      Late: rate.late,
      Absent: rate.absent,
      Excused: rate.excused,
      "Attendance %": rate.rate,
    } as ReportRow;
  });
  rows.sort(
    (a, b) =>
      Number(a["Attendance %"] ?? 101) - Number(b["Attendance %"] ?? 101) ||
      String(a.Name).localeCompare(String(b.Name)),
  );
  const overall = attendanceRate(
    i.rows.filter((r) => i.people.some((p) => p.studentId === r.studentId)),
  );
  return {
    columns: [
      "Student number",
      "Name",
      "Sessions",
      "Present",
      "Late",
      "Absent",
      "Excused",
      "Attendance %",
    ],
    rows,
    summary: {
      learners: rows.length,
      overallAttendancePercent: overall.rate,
      sessionsRecorded: new Set(i.rows.map((r) => r.sessionDate.toISOString().slice(0, 10))).size,
    },
  };
}

export type ActivityIn = {
  people: Person[];
  lastLogin: ReadonlyMap<string, Date | null>;
  lastLesson: ReadonlyMap<string, Date | null>;
  now: Date;
  days?: number;
};

/** ANA015, RPT014 — last activity is the later of the last sign-in and the last lesson activity. Never-active people come first. */
export function inactivity(i: ActivityIn): ReportOut {
  const days = i.days ?? INACTIVE_DAYS;
  const cutoff = i.now.getTime() - days * DAY;
  const rows: ReportRow[] = [];
  for (const p of i.people) {
    const a = i.lastLogin.get(p.userId) ?? null,
      b = i.lastLesson.get(p.studentId) ?? null;
    const last = a && b ? (a > b ? a : b) : (a ?? b);
    if (last && last.getTime() >= cutoff) continue;
    rows.push({
      "Student number": p.studentNumber,
      Name: p.fullName,
      "Last active": last ? last.toISOString().slice(0, 10) : null,
      "Days inactive": last ? Math.floor((i.now.getTime() - last.getTime()) / DAY) : null,
    } as ReportRow);
  }
  rows.sort(
    (x, y) =>
      (x["Days inactive"] === null
        ? -1
        : y["Days inactive"] === null
          ? 1
          : Number(y["Days inactive"]) - Number(x["Days inactive"])) ||
      String(x.Name).localeCompare(String(y.Name)),
  );
  return {
    columns: ["Student number", "Name", "Last active", "Days inactive"],
    rows,
    summary: { inactiveLearners: rows.length, onClass: i.people.length, thresholdDays: days },
  };
}

/** ANA014 — an approved extension moves the deadline for that person; drafts and unpublished work are not "missing". */
export function missingWork(i: {
  people: Person[];
  assignments: { id: string; title: string; dueAt: Date; status: string }[];
  handedIn: { assignmentId: string; userId: string }[];
  extensions: { assignmentId: string; userId: string; newDueAt: Date }[];
  now: Date;
}): ReportOut {
  const done = new Set(i.handedIn.map((h) => `${h.assignmentId}|${h.userId}`));
  const ext = new Map(i.extensions.map((e) => [`${e.assignmentId}|${e.userId}`, e.newDueAt]));
  const rows: ReportRow[] = [];
  for (const a of i.assignments) {
    if (a.status !== "PUBLISHED") continue;
    for (const p of i.people) {
      const key = `${a.id}|${p.userId}`;
      const due = ext.get(key) && ext.get(key)! > a.dueAt ? ext.get(key)! : a.dueAt;
      if (due.getTime() >= i.now.getTime() || done.has(key)) continue;
      rows.push({
        "Student number": p.studentNumber,
        Name: p.fullName,
        Assignment: a.title,
        Due: due.toISOString().slice(0, 10),
        "Days overdue": Math.floor((i.now.getTime() - due.getTime()) / DAY),
      } as ReportRow);
    }
  }
  rows.sort(
    (a, b) =>
      Number(b["Days overdue"]) - Number(a["Days overdue"]) ||
      String(a.Name).localeCompare(String(b.Name)),
  );
  return {
    columns: ["Student number", "Name", "Assignment", "Due", "Days overdue"],
    rows,
    summary: {
      missingItems: rows.length,
      learnersAffected: new Set(rows.map((r) => r["Student number"])).size,
    },
  };
}

export type RiskSignal = "inactive" | "missing_work" | "low_attendance" | "score_dropping";
/** ANA013, RPT015 — one row per learner with every signal that applies; learners with none are left out. */
export function atRiskReport(i: {
  people: Person[];
  signals: { studentId: string; signal: RiskSignal; detail: string }[];
}): ReportOut {
  const by = new Map<string, { signal: RiskSignal; detail: string }[]>();
  for (const s of i.signals) by.set(s.studentId, [...(by.get(s.studentId) ?? []), s]);
  const label: Record<RiskSignal, string> = {
    inactive: "Inactive",
    missing_work: "Missing work",
    low_attendance: "Low attendance",
    score_dropping: "Scores dropping",
  };
  const rows: ReportRow[] = [];
  for (const p of i.people) {
    const list = by.get(p.studentId);
    if (!list?.length) continue;
    const kinds = [...new Set(list.map((s) => s.signal))];
    rows.push({
      "Student number": p.studentNumber,
      Name: p.fullName,
      Signals: kinds.length,
      "What was found": kinds.map((k) => label[k]).join("; "),
      Detail: list
        .map((s) => s.detail)
        .join(" | ")
        .slice(0, 400),
    } as ReportRow);
  }
  rows.sort(
    (a, b) => Number(b.Signals) - Number(a.Signals) || String(a.Name).localeCompare(String(b.Name)),
  );
  return {
    columns: ["Student number", "Name", "Signals", "What was found", "Detail"],
    rows,
    summary: {
      atRisk: rows.length,
      onClass: i.people.length,
      atRiskPercent: percentOf(rows.length, i.people.length),
    },
  };
}

/** ANA006, ANA025, RPT010 — competent = level "competent" or "advanced"; gap = share of the class not yet competent. */
export function competencyReport(i: {
  classSize: number;
  competencies: { id: string; name: string; records: { studentId: string; level: string }[] }[];
  gapThresholdPercent?: number;
}): ReportOut {
  const thr = i.gapThresholdPercent ?? 50;
  const rows = i.competencies
    .map((c) => {
      const best = new Map<string, string>();
      for (const r of c.records)
        if (
          r.level === "advanced" ||
          !best.has(r.studentId) ||
          (best.get(r.studentId) === "developing" && r.level === "competent")
        )
          best.set(r.studentId, r.level);
      const competent = [...best.values()].filter(
        (l) => l === "competent" || l === "advanced",
      ).length;
      const pct = percentOf(competent, i.classSize);
      return {
        Competency: c.name,
        "Class size": i.classSize,
        Competent: competent,
        Developing: best.size - competent,
        "Not yet assessed": Math.max(0, i.classSize - best.size),
        "Competent %": pct,
        Gap: pct === null || pct < thr ? "Gap" : "",
      } as ReportRow;
    })
    .sort(
      (a, b) =>
        Number(a["Competent %"] ?? -1) - Number(b["Competent %"] ?? -1) ||
        String(a.Competency).localeCompare(String(b.Competency)),
    );
  return {
    columns: [
      "Competency",
      "Class size",
      "Competent",
      "Developing",
      "Not yet assessed",
      "Competent %",
      "Gap",
    ],
    rows,
    summary: {
      competencies: rows.length,
      gaps: rows.filter((r) => r.Gap === "Gap").length,
      gapThresholdPercent: thr,
    },
  };
}

/** ANA027, RPT016 */
export function interventionReport(i: {
  items: {
    fullName: string;
    studentNumber: string;
    reason: string;
    action: string | null;
    status: string;
    outcome: string | null;
    createdAt: Date;
    closedAt: Date | null;
  }[];
}): ReportOut {
  const rows = [...i.items]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .map(
      (x) =>
        ({
          "Student number": x.studentNumber,
          Name: x.fullName,
          Reason: x.reason,
          Action: x.action,
          Status: x.status,
          Outcome: x.outcome,
          Opened: x.createdAt.toISOString().slice(0, 10),
          "Days to close": x.closedAt
            ? Math.max(0, Math.round((x.closedAt.getTime() - x.createdAt.getTime()) / DAY))
            : null,
        }) as ReportRow,
    );
  const closed = i.items.filter((x) => x.status === "CLOSED");
  const days = closed
    .filter((x) => x.closedAt)
    .map((x) => (x.closedAt!.getTime() - x.createdAt.getTime()) / DAY);
  return {
    columns: [
      "Student number",
      "Name",
      "Reason",
      "Action",
      "Status",
      "Outcome",
      "Opened",
      "Days to close",
    ],
    rows,
    summary: {
      total: rows.length,
      open: i.items.filter((x) => x.status !== "CLOSED").length,
      closed: closed.length,
      averageDaysToClose: days.length ? r1(days.reduce((a, b) => a + b, 0) / days.length) : null,
    },
  };
}

/** RPT002, ANA020 — what the trainer has done on this course. Turnaround is submission to marking, over marked work only. */
export function trainerActivity(i: {
  lessonsPublished: number;
  lessonsDraft: number;
  assignmentsPublished: number;
  marked: { submittedAt: Date; gradedAt: Date }[];
  awaitingMarking: number;
  announcements: number;
  liveClasses: number;
}): ReportOut {
  const hours = i.marked
    .filter((m) => m.gradedAt >= m.submittedAt)
    .map((m) => (m.gradedAt.getTime() - m.submittedAt.getTime()) / 3_600_000);
  const avg = hours.length ? r1(hours.reduce((a, b) => a + b, 0) / hours.length) : null;
  const rows: ReportRow[] = [
    { Measure: "Lessons published", Value: i.lessonsPublished },
    { Measure: "Lessons in draft", Value: i.lessonsDraft },
    { Measure: "Assignments published", Value: i.assignmentsPublished },
    { Measure: "Submissions marked", Value: i.marked.length },
    { Measure: "Submissions waiting to be marked", Value: i.awaitingMarking },
    { Measure: "Average marking turnaround (hours)", Value: avg },
    { Measure: "Announcements posted", Value: i.announcements },
    { Measure: "Live classes held", Value: i.liveClasses },
  ];
  return {
    columns: ["Measure", "Value"],
    rows,
    summary: { averageTurnaroundHours: avg, awaitingMarking: i.awaitingMarking },
  };
}

/** ANA016 — lessons that fewer than half of those who opened them finish, and assessments most of the class fails. */
export function learningDifficulty(i: {
  lessons: { title: string; opened: number; completed: number }[];
  assessments: { title: string; marked: number; passRate: number | null }[];
  minOpened?: number;
}): ReportOut {
  const minOpened = i.minOpened ?? 3;
  const rows: ReportRow[] = [];
  for (const l of i.lessons) {
    if (l.opened < minOpened) continue; // too few readers to say anything
    const fin = percentOf(l.completed, l.opened);
    if (fin !== null && fin < 50)
      rows.push({
        Type: "Lesson",
        Item: l.title,
        Measure: "Finish rate %",
        Value: fin,
        Why: `${l.completed} of ${l.opened} who opened it finished`,
      });
  }
  for (const a of i.assessments)
    if (a.marked >= minOpened && a.passRate !== null && a.passRate < 50)
      rows.push({
        Type: "Assessment",
        Item: a.title,
        Measure: "Pass rate %",
        Value: a.passRate,
        Why: `Fewer than half of ${a.marked} marked learners passed`,
      });
  rows.sort((a, b) => Number(a.Value) - Number(b.Value));
  return {
    columns: ["Type", "Item", "Measure", "Value", "Why"],
    rows,
    summary: { indicators: rows.length, minimumLearnersConsidered: minOpened },
  };
}

// ---- anonymised export (RPT039, ANA036) ----------------------------------------------------------------------------

/** Stable per-report pseudonym: the same learner gets the same label inside one report, never a name or number. */
export function pseudonymLabels(ids: string[]): Map<string, string> {
  const m = new Map<string, string>();
  [...new Set(ids)]
    .sort()
    .forEach((id, i) => m.set(id, `Learner ${String(i + 1).padStart(3, "0")}`));
  return m;
}

const PERSON_COLUMNS = ["Student number", "Name"];

/**
 * Removes the name and student number from a report. A pseudonym replaces them so rows can still be told apart.
 * A class smaller than MIN_GROUP_SIZE is refused for personal reports: with so few people a "pseudonymous" row is
 * recognisable from context alone.
 */
export function anonymise(
  out: ReportOut,
  def: ReportDef,
  classSize: number,
): { ok: true; out: ReportOut } | { ok: false; message: string } {
  if (!def.personal) return { ok: true, out }; // aggregated already
  if (!groupLargeEnough(classSize))
    return {
      ok: false,
      message: `This class has fewer than ${MIN_GROUP_SIZE} learners, so an anonymised version could be traced back to individuals. Export it with names under the usual access rules instead.`,
    };
  const labels = pseudonymLabels(out.rows.map((r) => String(r["Student number"] ?? "")));
  const columns = ["Learner", ...out.columns.filter((c) => !PERSON_COLUMNS.includes(c))];
  const rows = out.rows.map((r) => {
    const next: ReportRow = { Learner: labels.get(String(r["Student number"] ?? "")) ?? "Learner" };
    for (const c of columns) if (c !== "Learner") next[c] = r[c];
    return next;
  });
  return { ok: true, out: { columns, rows, summary: out.summary } };
}

// ---- who may run what (ANA036) --------------------------------------------------------------------------------------

/** Student-facing reports never come from this service; a learner sees only their own progress through the student screens. */
export const COURSE_REPORT_ROLES = [
  "TRAINER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "QA_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "EXAMINATION_OFFICER",
  "SUPER_ADMIN",
] as const;
export const mayRunCourseReports = (role: string): boolean =>
  (COURSE_REPORT_ROLES as readonly string[]).includes(role);
/** Reports that name learners and their difficulties are limited to those who teach or oversee the course. */
export const SENSITIVE_KEYS: CourseReportKey[] = [
  "at-risk",
  "interventions",
  "inactivity",
  "missing-work",
];
export const maySeeSensitive = (role: string): boolean =>
  role === "TRAINER" ||
  role === "DEPARTMENT_HEAD" ||
  role === "SUPER_ADMIN" ||
  role === "PRINCIPAL" ||
  role === "DEPUTY_PRINCIPAL" ||
  role === "EXAMINATION_OFFICER";

// ---- scheduling (RPT029, RPT038) ---------------------------------------------------------------------------------------

export const FREQUENCIES = ["daily", "weekly", "monthly"] as const;
export type Frequency = (typeof FREQUENCIES)[number];
export const isFrequency = (v: unknown): v is Frequency =>
  typeof v === "string" && (FREQUENCIES as readonly string[]).includes(v);

/** When the next delivery is due: the same thresholds the scheduler job uses (20 h, 6.5 d, 27 d), so the screen and the job agree. */
export function nextDueAt(frequency: string, lastRunAt: Date | null, now = new Date()): Date {
  if (!lastRunAt) return now;
  const hours =
    frequency === "daily"
      ? 20
      : frequency === "weekly"
        ? 24 * 6.5
        : frequency === "monthly"
          ? 24 * 27
          : Infinity;
  return Number.isFinite(hours)
    ? new Date(lastRunAt.getTime() + hours * 3_600_000)
    : new Date(8640000000000000);
}

// ---- saved templates (RPT034) ---------------------------------------------------------------------------------------

export type TemplateFilters = { courseId: string; anonymise: boolean; days: number | null };
export function parseTemplateFilters(raw: unknown): TemplateFilters | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.courseId !== "string" || !o.courseId) return null;
  const days =
    typeof o.days === "number" && Number.isInteger(o.days) && o.days >= 1 && o.days <= 365
      ? o.days
      : null;
  return { courseId: o.courseId, anonymise: o.anonymise === true, days };
}

export const MAX_ROWS = 5000;
