// A9 (STU024) — what a student is shown for a published assessment result.
// /me/results used to return the whole Submission and Assessment rows: the marker's user id, the AI-assisted and
// integrity flags, the similarity score and note, regrade and moderation fields. Those are staff-only. This projects
// an explicit list, and shows an unmarked attempt as "awaiting marking" instead of a score of null.
// A13 (GRD005, GRD008, GRD026, GRD027): the view also carries the percentage, letter and pass/fail, and the rubric breakdown when the
// work was marked against a rubric, so a student can see where marks were gained and lost, not only the total.
// Pure functions, no database imports.
import { breakdownForStudent, resultExtras, type CriterionBreakdown } from "./gradebook-rules.js";
import type { GradeBand } from "./grade-scale.js";

export type ResultSource = {
  id: string;
  score: number | null;
  feedback: string | null;
  submittedAt: Date;
  gradedAt: Date | null;
  criteriaScores?: unknown;
  assessment: {
    id: string;
    title: string;
    type: string;
    totalMarks: number;
    passMarkPercent?: number | null;
  } | null;
};

export type StudentResultView = {
  id: string;
  submittedAt: Date;
  gradedAt: Date | null;
  score: number | null;
  feedback: string | null;
  status: "marked" | "awaiting_marking";
  percent: number | null;
  letter: string | null;
  passed: boolean | null;
  breakdown: CriterionBreakdown[] | null;
  assessment: { id: string; title: string; type: string; totalMarks: number } | null;
};

export type ResultContext = { passMark: number; bands?: ReadonlyArray<GradeBand> };

export function studentResultView(s: ResultSource, ctx?: ResultContext): StudentResultView {
  const marked = s.score !== null && s.score !== undefined;
  // The assessment's own pass mark wins over the institution's. Without a context only the percentage is worked out.
  const total = s.assessment?.totalMarks ?? 0;
  const x =
    ctx && marked
      ? resultExtras(s.score, total, s.assessment?.passMarkPercent ?? ctx.passMark, ctx.bands)
      : {
          percent:
            marked && total > 0 ? Math.round(((s.score as number) / total) * 1000) / 10 : null,
          letter: null,
          passed: null,
        };
  return {
    id: s.id,
    submittedAt: s.submittedAt,
    gradedAt: s.gradedAt,
    score: marked ? s.score : null,
    feedback: marked ? s.feedback : null,
    status: marked ? "marked" : "awaiting_marking",
    percent: x.percent,
    letter: x.letter,
    passed: x.passed,
    breakdown: marked ? breakdownForStudent(s.criteriaScores) : null,
    assessment: s.assessment
      ? {
          id: s.assessment.id,
          title: s.assessment.title,
          type: s.assessment.type,
          totalMarks: s.assessment.totalMarks,
        }
      : null,
  };
}
