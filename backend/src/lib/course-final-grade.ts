// A8 (GRD003/GRD010/GRD038) — the final unit grade, worked out the same way the gradebook shows it.
//
// Before this, finalizeCourseResults() added up every attempt of every approved assessment and ignored two things the
// trainer had configured and the student could see in the gradebook: the category weights, and assignments. A student
// who skipped the final exam also kept a high grade, because work never handed in simply wasn't counted. Pure functions,
// no database imports, so the rules can be tested on their own.
import { aggregateAttempts, type GradingMethod } from "./quiz-engine.js";
import { percentToLetterGrade, type GradeBand } from "./grade-scale.js";
import { weightedCourseGrade } from "./gradebook-engine.js";

export type FinalEntry = { category: string; earned: number; possible: number };

export type FinalAssessment = {
  category: string;
  totalMarks: number;
  gradingMethod: string;
  submissions: { studentUserId: string; score: number | null; submittedAt: Date }[];
};
export type FinalAssignment = {
  category: string;
  totalMarks: number;
  dueAt: Date;
  competencyBased: boolean;
  /** false while the trainer is still holding grades back — a mark the student cannot see yet does not count. */
  released: boolean;
  submissions: { studentUserId: string; score: number | null }[];
};

/**
 * What one student has earned out of what was available.
 *  - an assessment never attempted counts as zero (it is approved, so the sitting is over);
 *  - an attempt still waiting for a marker is left out rather than counted as zero;
 *  - an assignment counts only once its grades are released; not handed in and past its deadline counts as zero.
 * Several attempts at one assessment become one mark by the assessment's own grading method (highest, average, …).
 */
export function entriesForStudent(
  studentUserId: string,
  assessments: FinalAssessment[],
  assignments: FinalAssignment[],
  now: Date,
): FinalEntry[] {
  const out: FinalEntry[] = [];
  for (const a of assessments) {
    if (!(a.totalMarks > 0)) continue;
    const mine = a.submissions.filter((s) => s.studentUserId === studentUserId);
    if (mine.length === 0) {
      out.push({ category: a.category, earned: 0, possible: a.totalMarks });
      continue;
    }
    const score = aggregateAttempts(mine, a.gradingMethod as GradingMethod);
    if (score === null) continue; // awaiting marking
    out.push({
      category: a.category,
      earned: Math.min(score, a.totalMarks),
      possible: a.totalMarks,
    });
  }
  for (const a of assignments) {
    if (a.competencyBased || !(a.totalMarks > 0) || !a.released) continue;
    const mine = a.submissions.find((s) => s.studentUserId === studentUserId);
    if (!mine) {
      if (a.dueAt.getTime() < now.getTime())
        out.push({ category: a.category, earned: 0, possible: a.totalMarks });
      continue;
    }
    if (mine.score === null) continue; // handed in, not marked yet
    out.push({
      category: a.category,
      earned: Math.min(mine.score, a.totalMarks),
      possible: a.totalMarks,
    });
  }
  return out;
}

/**
 * The unit's overall percentage and letter.
 *  - With category weights set: the gradebook's own weighted calculation (weightedCourseGrade), so the number a trainer sees
 *    and the grade that is written are the same.
 *  - With no weights: marks-weighted across everything counted (a 100-mark exam outweighs a 20-mark CAT), as results
 *    processing always did.
 * null when nothing is countable.
 */
export function finalCourseGrade(
  entries: FinalEntry[],
  weights: Record<string, number>,
  bands?: ReadonlyArray<GradeBand>,
): { percent: number; letter: string; weighted: boolean } | null {
  const usable = entries.filter((e) => e.possible > 0);
  if (usable.length === 0) return null;
  const weightTotal = Object.values(weights).reduce((s, w) => s + (w > 0 ? w : 0), 0);
  if (weightTotal > 0) {
    const g = weightedCourseGrade(
      usable.map((e) => ({ category: e.category, percent: (e.earned / e.possible) * 100 })),
      weights,
      bands,
    );
    if (g.percent !== null && g.letter !== null && g.weighted && g.coveredWeight > 0)
      return { percent: g.percent, letter: g.letter, weighted: true };
  }
  const earned = usable.reduce((s, e) => s + e.earned, 0);
  const possible = usable.reduce((s, e) => s + e.possible, 0);
  const percent = Math.round((earned / possible) * 1000) / 10;
  return {
    percent,
    letter: percentToLetterGrade((earned / possible) * 100, bands),
    weighted: false,
  };
}

/**
 * GRD015 — which attempt a grade-change request should amend: the one that decides the official grade.
 * Highest-wins amends the best attempt, first-wins the earliest, otherwise (latest, average) the most recent marked one.
 * Unmarked attempts are only chosen when nothing is marked.
 */
export function pickAmendableAttempt<T extends { score: number | null; submittedAt: Date }>(
  attempts: T[],
  method: string,
): T | null {
  if (attempts.length === 0) return null;
  const marked = attempts.filter((a) => a.score !== null);
  const pool = marked.length ? marked : attempts;
  const byTime = [...pool].sort((a, b) => a.submittedAt.getTime() - b.submittedAt.getTime());
  if (method === "FIRST") return byTime[0];
  if (method === "HIGHEST")
    return [...pool].sort(
      (a, b) =>
        (b.score ?? -1) - (a.score ?? -1) || b.submittedAt.getTime() - a.submittedAt.getTime(),
    )[0];
  return byTime[byTime.length - 1];
}
