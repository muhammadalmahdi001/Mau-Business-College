// A13 (GRD001, 004, 005, 007, 008, 011, 013, 019, 023, 026–029, 044; TRN018, 022) — pure gradebook rules. No database imports.
//
// Faults these close:
//  * the gradebook left missed past-due work out of the overall grade while grade finalization counts it as zero, so a
//    student who skipped the final exam saw a high "current grade" that the recorded grade then contradicted — and every
//    such student was reported as a "discrepancy" on the class analysis;
//  * a competency-based assignment showed "to mark" for ever (it has no score, only COMPETENT / NOT_YET_COMPETENT) and was
//    counted as awaiting marking in the student's and the class totals;
//  * a mark on an assignment whose grades are still held back counted in the trainer's overall but not in the final grade;
//  * the marks import silently ignored every row after the 1,000th;
//  * the results list had no percentage, letter or pass/fail, and a rubric-marked result showed only the total.
import { percentToLetterGrade, type GradeBand } from "./grade-scale.js";

export const MAX_IMPORT_ROWS = 1000;

export type CellState =
  | "GRADED"
  | "MISSING"
  | "AWAITING"
  | "NOT_DUE"
  | "WITHHELD"
  | "COMPETENT"
  | "NOT_YET_COMPETENT";

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

export type CellInput = {
  totalMarks: number;
  score: number | null;
  submitted: boolean;
  isPastDue: boolean;
  competencyBased?: boolean;
  competencyResult?: string | null;
  /** The trainer is still holding this assignment's grades back: the mark is shown to staff but is not part of the overall yet. */
  held?: boolean;
};

export type CellResult = {
  state: CellState;
  percent: number | null;
  /** What this cell adds to the overall (marks earned out of marks possible; 0 for missed past-due work), or null when it is left out. */
  entry: { earned: number; possible: number } | null;
};

/**
 * One cell of the matrix.
 *  - competency-based work is COMPETENT / NOT_YET_COMPETENT once marked, never a percentage, and never part of the overall;
 *  - a mark counts as its percentage (unless the grades are held);
 *  - handed in but unmarked is left out; not handed in and past due is missed work and counts as zero (the same rule as
 *    course-final-grade.ts, so the figure on screen is the figure that gets recorded).
 */
export function cellFor(i: CellInput): CellResult {
  if (i.competencyBased) {
    if (i.competencyResult === "COMPETENT")
      return { state: "COMPETENT", percent: null, entry: null };
    if (i.competencyResult === "NOT_YET_COMPETENT")
      return { state: "NOT_YET_COMPETENT", percent: null, entry: null };
    if (i.submitted) return { state: "AWAITING", percent: null, entry: null };
    return { state: i.isPastDue ? "MISSING" : "NOT_DUE", percent: null, entry: null };
  }
  if (i.score !== null && i.score !== undefined) {
    const percent = i.totalMarks > 0 ? r1((i.score / i.totalMarks) * 100) : null;
    return {
      state: "GRADED",
      percent,
      entry:
        i.held || !(i.totalMarks > 0)
          ? null
          : { earned: Math.min(i.score, i.totalMarks), possible: i.totalMarks },
    };
  }
  if (i.submitted) return { state: "AWAITING", percent: null, entry: null };
  return i.isPastDue
    ? {
        state: "MISSING",
        percent: null,
        entry: i.totalMarks > 0 ? { earned: 0, possible: i.totalMarks } : null,
      }
    : { state: "NOT_DUE", percent: null, entry: null };
}

/** GRD008 — pass or fail at the pass mark. null when there is nothing to judge yet. */
export function passFlag(percent: number | null | undefined, passMark: number): boolean | null {
  if (percent === null || percent === undefined || !Number.isFinite(percent)) return null;
  return percent >= passMark;
}

/** How many students are in each state for one item (GRD013 / GRD029 / GRD031: who is competent, who is missing, who is waiting). */
export function stateCounts(states: ReadonlyArray<string | undefined>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of states) if (s) out[s] = (out[s] ?? 0) + 1;
  return out;
}

/** Top and bottom of the class without repeating anyone: with fewer than six ranked students the two lists would overlap. */
export function topAndBottom<T>(ranked: readonly T[], n = 3): { top: T[]; bottom: T[] } {
  const top = ranked.slice(0, n);
  const rest = ranked.slice(top.length);
  const bottom = rest.slice(-n).reverse();
  return { top, bottom };
}

// ---------------------------------------------------------------------------------------------- marks import (GRD019)

export type ImportGood = {
  userId: string;
  studentNumber: string;
  score: number;
  feedback: string | null;
};
export type ImportError = { row: number; message: string };

/**
 * Check a parsed CSV (header + rows) against the roster. `byNumber` maps a lower-cased student number to the user id.
 * Reports every problem instead of stopping at the first, flags a file longer than the cap instead of quietly ignoring the
 * rest, and keeps scores to two decimals.
 */
export function parseMarksImport(
  table: string[][],
  o: { totalMarks: number; byNumber: ReadonlyMap<string, string>; maxRows?: number },
): { headerError: string | null; good: ImportGood[]; errors: ImportError[]; rows: number } {
  const max = o.maxRows ?? MAX_IMPORT_ROWS;
  const header = (table[0] ?? []).map((h) => h.trim().toLowerCase());
  const iNum = header.indexOf("student_number"),
    iScore = header.indexOf("score"),
    iFb = header.indexOf("feedback");
  if (iNum < 0 || iScore < 0)
    return {
      headerError: "The first row must contain student_number and score columns.",
      good: [],
      errors: [],
      rows: 0,
    };
  const body = table.slice(1);
  const errors: ImportError[] = [];
  const good: ImportGood[] = [];
  const seen = new Set<string>();
  if (body.length > max)
    errors.push({
      row: max + 2,
      message: `The file has ${body.length} rows; at most ${max} can be imported at once. Split it and import the rest separately.`,
    });
  body.slice(0, max).forEach((r, i) => {
    const row = i + 2;
    const rawNum = (r[iNum] ?? "").trim(),
      num = rawNum.toLowerCase(),
      rawScore = (r[iScore] ?? "").trim();
    const userId = o.byNumber.get(num);
    if (!userId)
      return void errors.push({
        row,
        message: `Student number "${rawNum}" is not enrolled in this course.`,
      });
    if (seen.has(num))
      return void errors.push({ row, message: `Student ${rawNum} appears more than once.` });
    seen.add(num);
    const score = rawScore === "" ? NaN : Number(rawScore);
    if (!Number.isFinite(score) || score < 0 || score > o.totalMarks)
      return void errors.push({
        row,
        message: `Score for ${rawNum} must be a number between 0 and ${o.totalMarks}.`,
      });
    good.push({
      userId,
      studentNumber: rawNum,
      score: r2(score),
      feedback: iFb >= 0 ? (r[iFb] ?? "").trim().slice(0, 2000) || null : null,
    });
  });
  return { headerError: null, good, errors, rows: body.length };
}

// ------------------------------------------------------------------------------------------ student-facing result extras

export type CriterionBreakdown = { name: string; score: number; maxMarks: number };

/** The rubric breakdown a student may see (criterion, mark, out of). Anything that is not a clean list is dropped, never half-shown. */
export function breakdownForStudent(raw: unknown): CriterionBreakdown[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out: CriterionBreakdown[] = [];
  for (const c of raw) {
    if (!c || typeof c !== "object") return null;
    const o = c as Record<string, unknown>;
    if (typeof o.name !== "string" || typeof o.score !== "number" || typeof o.maxMarks !== "number")
      return null;
    if (!Number.isFinite(o.score) || !Number.isFinite(o.maxMarks)) return null;
    out.push({ name: o.name.slice(0, 200), score: r2(o.score), maxMarks: r2(o.maxMarks) });
  }
  return out;
}

/** GRD005 / GRD008 — percentage, letter and pass/fail for a mark out of a total. All null when there is no mark. */
export function resultExtras(
  score: number | null,
  totalMarks: number,
  passMark: number,
  bands?: ReadonlyArray<GradeBand>,
): { percent: number | null; letter: string | null; passed: boolean | null } {
  if (score === null || score === undefined || !(totalMarks > 0))
    return { percent: null, letter: null, passed: null };
  const exact = (score / totalMarks) * 100;
  return {
    percent: r1(exact),
    letter: percentToLetterGrade(exact, bands),
    passed: passFlag(exact, passMark),
  };
}

/** A file name that is safe in a header and on disk: letters, digits, dot, dash and underscore only. */
export function safeFileName(base: string, ext: string): string {
  const cleaned = String(base ?? "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, 80);
  return `${cleaned || "report"}.${ext.replace(/[^A-Za-z0-9]/g, "")}`;
}
