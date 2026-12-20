import { defineService } from "../../core/service";

export interface RubricScore {
  criterionId: string;
  score: number;
  max: number;
}
export interface PresentationReportInput {
  kind: "presentation" | "report";
  durationMin?: number;
  wordCount?: number;
  rubric: RubricScore[];
  passFraction: number;
  limits: {
    minDurationMin?: number;
    maxDurationMin?: number;
    minWords?: number;
    maxWords?: number;
  };
  assessorReviewed: boolean;
}
export interface PresentationReportOutput {
  suggestedCriteria: string[];
  notYetShown: string[];
  formatProblems: string[];
  overallPct: number;
  needsAssessorReview: boolean;
}

/** Links a simulated presentation or report to criteria through rubric scores; format limits are checked first and nothing is suggested until an assessor has reviewed. */
export default defineService<PresentationReportInput, PresentationReportOutput>(
  {
    code: "POE-VBL-007",
    name: "Link presentations and business reports to applicable criteria",
    roles: ["trainer", "internal_assessor", "system_admin"],
  },
  (i) => {
    const formatProblems: string[] = [];
    const l = i.limits;
    if (i.kind === "presentation") {
      if (i.durationMin === undefined) formatProblems.push("duration not recorded");
      else {
        if (l.minDurationMin !== undefined && i.durationMin < l.minDurationMin)
          formatProblems.push(`presentation was ${i.durationMin} min; minimum ${l.minDurationMin}`);
        if (l.maxDurationMin !== undefined && i.durationMin > l.maxDurationMin)
          formatProblems.push(`presentation was ${i.durationMin} min; maximum ${l.maxDurationMin}`);
      }
    } else {
      if (i.wordCount === undefined) formatProblems.push("word count not recorded");
      else {
        if (l.minWords !== undefined && i.wordCount < l.minWords)
          formatProblems.push(`report has ${i.wordCount} words; minimum ${l.minWords}`);
        if (l.maxWords !== undefined && i.wordCount > l.maxWords)
          formatProblems.push(`report has ${i.wordCount} words; maximum ${l.maxWords}`);
      }
    }
    const shown = i.rubric.filter((r) => r.max > 0 && r.score / r.max >= i.passFraction);
    const total = i.rubric.reduce((a, r) => a + r.max, 0),
      got = i.rubric.reduce((a, r) => a + r.score, 0);
    const ok = formatProblems.length === 0 && i.assessorReviewed;
    return {
      suggestedCriteria: ok ? shown.map((r) => r.criterionId) : [],
      notYetShown: i.rubric.filter((r) => !shown.includes(r)).map((r) => r.criterionId),
      formatProblems,
      overallPct: total ? Math.round((got / total) * 1000) / 10 : 0,
      needsAssessorReview: !i.assessorReviewed,
    };
  },
);
