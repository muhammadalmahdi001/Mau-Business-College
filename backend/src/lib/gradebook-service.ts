// A13 (GRD001, 002, 004, 005, 007, 008, 011, 013, 019, 023, 027–032, 037; TRN018, 022) — the gradebook service.
// The matrix, the marks import, the class analysis, the grade-change history and the course comparison used to sit inside
// routes/lms-extras.ts; the routes now only check who is asking and call these. Rules are in gradebook-rules.ts (pure).
import { prisma } from "./prisma.js";
import { loadAdjustments } from "./gradebook-adjustment-loader-service.js"; // A32 GRD034-037
import { adjustCell } from "./grade-ops-rules.js";
import {
  canTeachCourse,
  teachingCourseFilter,
  trainerIdForUser,
  type Actor,
} from "./course-access.js";
import { enrolledStudents } from "./course-roster-db.js";
import { gradesVisibleAt } from "./assignment-access.js";
import { assessmentVisibleToStudent } from "./grade-visibility.js";
import { aggregateAttempts, parseCsv, type GradingMethod } from "./quiz-engine.js";
import { gradeDiscrepancy, itemSummary, trend } from "./gradebook-engine.js";
import { finalCourseGrade } from "./course-final-grade.js";
import { getGradeBands, getPassMarkPercent } from "./settings.js";
import { scoreStats } from "./score-stats.js";
import { notifyOnce } from "./reminder-jobs.js";
import {
  cellFor,
  parseMarksImport,
  passFlag,
  stateCounts,
  topAndBottom,
  type CellState,
} from "./gradebook-rules.js";
import type { Prisma } from "@prisma/client";

const r1 = (n: number) => Math.round(n * 10) / 10;

export type GradebookItem = {
  id: string;
  kind: "ASSESSMENT" | "ASSIGNMENT";
  title: string;
  category: string;
  totalMarks: number;
  dueAt: Date | null;
  visibleToStudents: boolean;
  competencyBased: boolean;
};
export type GradebookCell = { score: number | null; percent: number | null; state: CellState };
export type GradebookRow = {
  studentUserId: string;
  studentId: string;
  fullName: string;
  studentNumber: string;
  intake: string;
  cells: Record<string, GradebookCell>;
  overall: {
    percent: number | null;
    letter: string | null;
    weighted: boolean;
    coveredWeight: number;
    passed: boolean | null;
  };
  missing: number;
  awaiting: number;
  competent: number;
  notYetCompetent: number;
};
export type Gradebook = {
  course: { id: string; title: string; unitId: string };
  items: GradebookItem[];
  weights: Record<string, number>;
  rows: GradebookRow[];
  passMark: number;
};
export type ServiceReply = { status: number; body: Record<string, unknown> };

export async function weightsFor(courseId: string): Promise<Record<string, number>> {
  const rows = await prisma.gradeWeight.findMany({ where: { courseId } });
  return Object.fromEntries(rows.map((r) => [r.category, r.weightPercent]));
}

/**
 * GRD001 — one matrix for a course: every assessment and assignment × every enrolled student. `forUserId` limits it to one
 * student's own view (only what has been released to them).
 * The overall comes from finalCourseGrade — the same function that writes the recorded grade — so the figure a trainer or
 * student sees is the figure that will be recorded (GRD011): missed past-due work counts as zero, competency-based work
 * and work awaiting a marker are left out, and held assignment grades do not count until they are released.
 */
export async function buildGradebook(
  courseId: string,
  opts: { forUserId?: string } = {},
): Promise<Gradebook | null> {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { id: true, title: true, unitId: true },
  });
  if (!course) return null;
  const now = new Date();
  const [assessments, assignments, roster, weights, bands, passMark] = await Promise.all([
    prisma.assessment.findMany({
      where: { courseId, isDraft: false },
      select: {
        id: true,
        title: true,
        type: true,
        totalMarks: true,
        gradingMethod: true,
        resultsPublished: true,
        closesAt: true,
        scheduledAt: true,
        durationMinutes: true,
        resultVisibility: true,
        markingMode: true,
        answerKeyReleaseAt: true,
      },
    }),
    prisma.assignment.findMany({ where: { courseId, status: "PUBLISHED" } }),
    enrolledStudents(course.unitId),
    weightsFor(courseId),
    getGradeBands(),
    getPassMarkPercent(),
  ]);
  const students = opts.forUserId ? roster.filter((s) => s.userId === opts.forUserId) : roster;
  const items: GradebookItem[] = [
    ...assessments.map((a) => ({
      id: a.id,
      kind: "ASSESSMENT" as const,
      title: a.title,
      category: a.type as string,
      totalMarks: a.totalMarks,
      dueAt: a.closesAt ?? a.scheduledAt,
      visibleToStudents: assessmentVisibleToStudent(a, now),
      competencyBased: false,
    })),
    ...assignments.map((a) => ({
      id: a.id,
      kind: "ASSIGNMENT" as const,
      title: a.title,
      category: a.category,
      totalMarks: a.totalMarks,
      dueAt: a.dueAt,
      visibleToStudents: gradesVisibleAt(a, now),
      competencyBased: a.competencyBased,
    })),
  ];
  const userIds = students.map((s) => s.userId);
  const [asmSubs, asgSubs] = await Promise.all([
    assessments.length
      ? prisma.submission.findMany({
          where: {
            assessmentId: { in: assessments.map((a) => a.id) },
            studentUserId: { in: userIds },
          },
          select: { assessmentId: true, studentUserId: true, score: true, submittedAt: true },
        })
      : [],
    assignments.length
      ? prisma.submission.findMany({
          where: {
            assignmentId: { in: assignments.map((a) => a.id) },
            studentUserId: { in: userIds },
            isDraft: false,
          },
          select: {
            assignmentId: true,
            studentUserId: true,
            score: true,
            submittedAt: true,
            competencyResult: true,
          },
        })
      : [],
  ]);
  const adjustments = await loadAdjustments(
    assessments.map((a) => a.id),
    userIds,
  ); // A32 GRD034-037: missing-work treatment, reassessment, misconduct link
  const method = new Map(assessments.map((a) => [a.id, a.gradingMethod as GradingMethod]));
  const grouped = new Map<string, { score: number | null; submittedAt: Date }[]>();
  for (const s of asmSubs) {
    const k = `${s.assessmentId}|${s.studentUserId}`;
    grouped.set(k, [...(grouped.get(k) ?? []), { score: s.score, submittedAt: s.submittedAt }]);
  }
  const asgBy = new Map(asgSubs.map((s) => [`${s.assignmentId}|${s.studentUserId}`, s]));
  const totalWeight = Object.values(weights).reduce((s, w) => s + (w > 0 ? w : 0), 0);

  const rows: GradebookRow[] = students.map((st) => {
    const cells: Record<string, GradebookCell> = {};
    const entries: { category: string; earned: number; possible: number }[] = [];
    let missing = 0,
      awaiting = 0,
      competent = 0,
      notYetCompetent = 0;
    for (const it of items) {
      const hidden = !!opts.forUserId && !it.visibleToStudents;
      let score: number | null = null,
        submitted = false,
        competencyResult: string | null = null;
      if (it.kind === "ASSESSMENT") {
        const att = grouped.get(`${it.id}|${st.userId}`) ?? [];
        submitted = att.length > 0;
        score = att.length ? aggregateAttempts(att, method.get(it.id) ?? "HIGHEST") : null;
        const adj = adjustCell(
          { score, submitted, total: it.totalMarks },
          adjustments.get(`${it.id}|${st.userId}`),
        );
        if (adj.skip) {
          cells[it.id] = { score: null, percent: null, state: "NOT_DUE" };
          continue;
        } // excused / deferred: not counted as missing
        score = adj.score;
        submitted = adj.submitted;
      } else {
        const s = asgBy.get(`${it.id}|${st.userId}`);
        submitted = !!s;
        score = s?.score ?? null;
        competencyResult = s?.competencyResult ?? null;
      }
      if (hidden) {
        cells[it.id] = { score: null, percent: null, state: submitted ? "WITHHELD" : "NOT_DUE" };
        continue;
      }
      const c = cellFor({
        totalMarks: it.totalMarks,
        score,
        submitted,
        isPastDue: !!it.dueAt && it.dueAt < now,
        competencyBased: it.competencyBased,
        competencyResult,
        held: it.kind === "ASSIGNMENT" && !it.visibleToStudents,
      });
      cells[it.id] = { score, percent: c.percent, state: c.state };
      if (c.state === "MISSING") missing++;
      if (c.state === "AWAITING") awaiting++;
      if (c.state === "COMPETENT") competent++;
      if (c.state === "NOT_YET_COMPETENT") notYetCompetent++;
      if (c.entry) entries.push({ category: it.category, ...c.entry });
    }
    const g = finalCourseGrade(entries, weights, bands);
    const coveredWeight = g?.weighted
      ? [...new Set(entries.map((e) => e.category))].reduce(
          (s, c) => s + (weights[c] > 0 ? weights[c] : 0),
          0,
        )
      : 0;
    return {
      studentUserId: st.userId,
      studentId: st.id,
      fullName: st.fullName,
      studentNumber: st.studentNumber,
      intake: st.intake,
      cells,
      overall: {
        percent: g?.percent ?? null,
        letter: g?.letter ?? null,
        weighted: g ? g.weighted : totalWeight > 0,
        coveredWeight,
        passed: passFlag(g?.percent, passMark),
      },
      missing,
      awaiting,
      competent,
      notYetCompetent,
    };
  });
  return { course, items, weights, rows, passMark };
}

/** GRD029/032 — per-item class numbers, plus how many students are in each state (competent, missing, awaiting …). */
export function itemStatistics(gb: Gradebook) {
  return gb.items.map((it) => {
    const pcts = gb.rows
      .map((r) => r.cells[it.id]?.percent)
      .filter((p): p is number => p !== null && p !== undefined);
    return {
      itemId: it.id,
      competencyBased: it.competencyBased,
      states: stateCounts(gb.rows.map((r) => r.cells[it.id]?.state)),
      ...itemSummary(pcts, gb.rows.length, gb.passMark),
    };
  });
}

export function classAverage(gb: Gradebook): number | null {
  const v = gb.rows.map((r) => r.overall.percent).filter((p): p is number => p !== null);
  return v.length ? r1(v.reduce((a, b) => a + b, 0) / v.length) : null;
}

/** GRD023 — the rows of the gradebook export. Every cell says what it is, so a blank never hides "competent" or "awaiting". */
export function gradebookExportRows(gb: Gradebook): (string | number | null)[][] {
  const head = [
    "student_number",
    "full_name",
    "intake",
    ...gb.items.map((i) =>
      i.competencyBased ? `${i.title} (competency)` : `${i.title} (/${i.totalMarks})`,
    ),
    "overall_percent",
    "letter",
    "result",
    "missing",
  ];
  const label = (s: CellState | undefined): string =>
    s === "MISSING"
      ? "MISSING"
      : s === "COMPETENT"
        ? "COMPETENT"
        : s === "NOT_YET_COMPETENT"
          ? "NOT YET COMPETENT"
          : s === "AWAITING"
            ? "AWAITING MARKING"
            : "";
  const body = gb.rows.map((r) => [
    r.studentNumber,
    r.fullName,
    r.intake,
    ...gb.items.map((i) => {
      const c = r.cells[i.id];
      return c?.score !== null && c?.score !== undefined && !i.competencyBased
        ? c.score
        : label(c?.state);
    }),
    r.overall.percent,
    r.overall.letter,
    r.overall.passed === null ? "" : r.overall.passed ? "PASS" : "FAIL",
    r.missing,
  ]);
  return [head, ...body];
}

/** GRD027/028 — the rows of one student's printable result report (item, category, mark, percentage, status) plus the overall line. */
export function studentReportRows(gb: Gradebook, row: GradebookRow): unknown[][] {
  const rows: unknown[][] = [["Assessment", "Category", "Result", "Out of", "Percent", "Status"]];
  for (const i of gb.items) {
    const c = row.cells[i.id];
    const result = i.competencyBased
      ? c?.state === "COMPETENT"
        ? "Competent"
        : c?.state === "NOT_YET_COMPETENT"
          ? "Not yet competent"
          : "—"
      : (c?.score ?? "—");
    rows.push([
      i.title,
      i.category.replace(/_/g, " "),
      result,
      i.competencyBased ? "—" : i.totalMarks,
      c?.percent == null ? "—" : `${c.percent}%`,
      (c?.state ?? "NOT_GRADED").replace(/_/g, " ").toLowerCase(),
    ]);
  }
  const o = row.overall;
  rows.push([
    "Overall",
    "",
    o.percent == null ? "—" : `${o.percent}% ${o.letter ?? ""}`.trim(),
    "",
    "",
    `${o.passed === null ? "no result yet" : o.passed ? "pass" : "fail"}; ${row.missing} missing; ${row.awaiting} awaiting marking`,
  ]);
  return rows;
}

/** A student's trend over graded work in date order (GRD028). */
export function studentTrend(gb: Gradebook, row: GradebookRow) {
  const dated = gb.items
    .filter((i) => row.cells[i.id]?.percent !== null && row.cells[i.id]?.percent !== undefined)
    .sort((a, b) => (a.dueAt?.getTime() ?? 0) - (b.dueAt?.getTime() ?? 0));
  return trend(dated.map((i) => row.cells[i.id].percent as number));
}

/** GRD029/030/032/033/038 — class analysis: per-item difficulty, distribution, letters, who is incomplete, recorded-vs-computed grades. */
export async function classAnalysis(courseId: string): Promise<Record<string, unknown> | null> {
  const gb = await buildGradebook(courseId);
  if (!gb) return null;
  const items = itemStatistics(gb).map((s, i) => ({
    title: gb.items[i].title,
    kind: gb.items[i].kind,
    category: gb.items[i].category,
    ...s,
  }));
  const overall = gb.rows.map((r) => r.overall.percent).filter((p): p is number => p !== null);
  const letters: Record<string, number> = {};
  for (const r of gb.rows)
    if (r.overall.letter) letters[r.overall.letter] = (letters[r.overall.letter] ?? 0) + 1;
  const ranked = [...gb.rows]
    .filter((r) => r.overall.percent !== null)
    .sort((a, b) => (b.overall.percent as number) - (a.overall.percent as number));
  const { top, bottom } = topAndBottom(ranked, 3);
  const enrolments = await prisma.enrollment.findMany({
    where: { unitId: gb.course.unitId, finalGrade: { not: null } },
    select: { finalGrade: true, student: { select: { userId: true } } },
  });
  const recorded = new Map(enrolments.map((e) => [e.student.userId, e.finalGrade]));
  const discrepancies = gb.rows.flatMap((r) => {
    const d = gradeDiscrepancy(recorded.get(r.studentUserId), r.overall.letter);
    return d.mismatch
      ? [{ studentNumber: r.studentNumber, fullName: r.fullName, note: d.note }]
      : [];
  });
  return {
    items,
    distribution: scoreStats(overall, gb.passMark),
    letters,
    passed: gb.rows.filter((r) => r.overall.passed === true).length,
    failed: gb.rows.filter((r) => r.overall.passed === false).length,
    atRiskBelowPass: gb.rows.filter((r) => r.overall.passed === false).length,
    top: top.map((r) => ({ fullName: r.fullName, percent: r.overall.percent })),
    bottom: bottom.map((r) => ({ fullName: r.fullName, percent: r.overall.percent })),
    incomplete: gb.rows
      .filter((r) => r.missing > 0 || r.awaiting > 0)
      .map((r) => ({
        studentNumber: r.studentNumber,
        fullName: r.fullName,
        missing: r.missing,
        awaiting: r.awaiting,
      })),
    competency: {
      competent: gb.rows.reduce((s, r) => s + r.competent, 0),
      notYetCompetent: gb.rows.reduce((s, r) => s + r.notYetCompetent, 0),
    },
    discrepancies,
    passMark: gb.passMark,
  };
}

/** GRD032 — compare the courses a trainer teaches (a super admin sees the first twelve by title). */
export async function compareTeachingCourses(actor: Actor) {
  const trainerId = actor.role === "SUPER_ADMIN" ? null : await trainerIdForUser(actor.id);
  if (actor.role !== "SUPER_ADMIN" && !trainerId) return [];
  const courses = await prisma.course.findMany({
    where: actor.role === "SUPER_ADMIN" ? {} : teachingCourseFilter(trainerId as string),
    select: { id: true, title: true, unit: { select: { code: true, title: true } } },
    orderBy: { title: "asc" },
    take: 12,
  });
  const out = [];
  for (const c of courses) {
    const gb = await buildGradebook(c.id);
    const v = gb
      ? gb.rows.map((r) => r.overall.percent).filter((p): p is number => p !== null)
      : [];
    const pass = gb?.passMark ?? (await getPassMarkPercent());
    out.push({
      courseId: c.id,
      title: c.title,
      unitCode: c.unit.code,
      students: gb?.rows.length ?? 0,
      graded: v.length,
      averagePercent: v.length ? r1(v.reduce((a, b) => a + b, 0) / v.length) : null,
      passRatePercent: v.length ? r1((v.filter((x) => x >= pass).length / v.length) * 100) : null,
    });
  }
  return out;
}

/** GRD023/037 — who changed which grade, when (assignment, assessment and quiz mark changes). */
export async function gradeChangeHistory(courseId: string) {
  const [asgs, asms] = await Promise.all([
    prisma.assignment.findMany({ where: { courseId }, select: { id: true } }),
    prisma.assessment.findMany({ where: { courseId }, select: { id: true } }),
  ]);
  const subs = await prisma.submission.findMany({
    where: {
      OR: [
        { assignmentId: { in: asgs.map((a) => a.id) } },
        { assessmentId: { in: asms.map((a) => a.id) } },
      ],
    },
    select: { id: true },
    orderBy: { submittedAt: "desc" },
    take: 5000,
  });
  const ids = [...asgs.map((a) => a.id), ...asms.map((a) => a.id), ...subs.map((s) => s.id)];
  const rows = await prisma.auditLog.findMany({
    where: {
      entityId: { in: ids },
      NOT: { action: { startsWith: "quiz.attempt." } },
      OR: [
        { action: { startsWith: "ASSIGNMENT_" } },
        { action: { contains: "GRADE" } },
        { action: { contains: "RESULT" } },
        { action: { contains: "REGRADE" } },
        { action: { startsWith: "quiz." } },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.userId).filter((x): x is string => !!x))] } },
    select: { id: true, email: true },
  });
  const by = new Map(users.map((u) => [u.id, u.email]));
  return rows.map((r) => ({
    at: r.createdAt,
    action: r.action,
    by: r.userId ? (by.get(r.userId) ?? r.userId) : "system",
    entityType: r.entityType,
    entityId: r.entityId,
    details: r.metadata,
  }));
}

/**
 * GRD019 — import marks for one assignment from a CSV (student_number, score[, feedback]).
 * dryRun reports every problem first; a real run applies all rows in one transaction (all or nothing), clears any stored late
 * penalty (the imported mark is final), records before/after for each student, and tells students whose grades are visible.
 */
export async function importAssignmentMarks(
  actor: Actor,
  courseId: string,
  input: { assignmentId: string; csv: string; dryRun?: boolean },
): Promise<ServiceReply> {
  if (!(await canTeachCourse(actor, courseId)))
    return { status: 403, body: { message: "You don't teach this course." } };
  const a = await prisma.assignment.findUnique({
    where: { id: input.assignmentId },
    include: { course: { select: { unitId: true } } },
  });
  if (!a || a.courseId !== courseId)
    return { status: 404, body: { message: "Assignment not found in this course." } };
  if (a.competencyBased)
    return {
      status: 400,
      body: { message: "Competency-based assignments are marked individually, not imported." },
    };
  if (a.status !== "PUBLISHED")
    return {
      status: 409,
      body: { message: "Publish the assignment before importing marks for it." },
    };
  const table = parseCsv(input.csv).filter((r) => r.some((c) => c.trim()));
  const roster = await enrolledStudents(a.course.unitId);
  const parsed = parseMarksImport(table, {
    totalMarks: a.totalMarks,
    byNumber: new Map(roster.map((s) => [s.studentNumber.toLowerCase(), s.userId])),
  });
  if (parsed.headerError) return { status: 400, body: { message: parsed.headerError } };
  if (input.dryRun || parsed.errors.length)
    return {
      status: parsed.errors.length && !input.dryRun ? 422 : 200,
      body: {
        dryRun: !!input.dryRun,
        valid: parsed.good.length,
        errors: parsed.errors,
        applied: 0,
        rows: parsed.rows,
      },
    };

  const now = new Date();
  const existing = await prisma.submission.findMany({
    where: { assignmentId: a.id, studentUserId: { in: parsed.good.map((g) => g.userId) } },
    orderBy: { submittedAt: "desc" },
  });
  const exBy = new Map<string, (typeof existing)[number]>();
  for (const e of existing) if (!exBy.has(e.studentUserId)) exBy.set(e.studentUserId, e);
  const ops: Prisma.PrismaPromise<unknown>[] = [];
  const changes: { studentNumber: string; before: number | null; after: number }[] = [];
  for (const g of parsed.good) {
    const ex = exBy.get(g.userId);
    const data = {
      score: g.score,
      rawScore: g.score,
      latePenaltyPct: null,
      feedback: g.feedback ?? ex?.feedback ?? null,
      gradedById: actor.id,
      gradedAt: now,
      isDraft: false,
      needsRegrade: false,
    };
    ops.push(
      ex
        ? prisma.submission.update({ where: { id: ex.id }, data })
        : prisma.submission.create({
            data: {
              ...data,
              assignmentId: a.id,
              studentUserId: g.userId,
              textAnswer: "(marks imported from CSV — no submission on the platform)",
              submittedAt: now,
            },
          }),
    );
    changes.push({ studentNumber: g.studentNumber, before: ex?.score ?? null, after: g.score });
  }
  await prisma.$transaction(ops);
  await prisma.auditLog
    .create({
      data: {
        userId: actor.id,
        action: "ASSIGNMENT_MARKS_IMPORTED",
        entityType: "Assignment",
        entityId: a.id,
        metadata: { rows: parsed.good.length, changes: changes.slice(0, 200) },
      },
    })
    .catch(() => undefined);
  let notified = 0;
  if (gradesVisibleAt(a, now)) {
    const r = await notifyOnce(
      parsed.good.map((g) => ({
        userId: g.userId,
        title: `Mark recorded: ${a.title}`.slice(0, 120),
        body: `Your mark for "${a.title}" has been recorded. Open the Assignment Centre to see it.`,
      })),
      "academic",
      1,
    ).catch(() => null);
    notified = r?.created ?? 0;
  }
  return { status: 201, body: { applied: parsed.good.length, errors: [], notified } };
}
