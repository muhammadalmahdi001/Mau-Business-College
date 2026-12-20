import { defineService } from "../../core/service";
export default defineService<
  {
    questions: Array<{
      id: string;
      criterionId: string;
      modelAnswerPoints: string[];
      pointsCovered: number;
      rating?: "satisfactory" | "partial" | "unsatisfactory";
    }>;
    minQuestions?: number;
    satisfactoryPct?: number;
  },
  {
    satisfactoryPct: number;
    understandingConfirmed: boolean;
    weakCriteria: string[];
    problems: string[];
  }
>(
  {
    code: "POE-QUAL-016",
    name: "Support assessor questioning to confirm learner understanding",
    roles: ["internal_assessor", "rpl_assessor", "external_assessor"],
  },
  ({ questions, minQuestions = 3, satisfactoryPct = 70 }) => {
    const problems: string[] = [];
    if (questions.length < minQuestions)
      problems.push(`at least ${minQuestions} questions required`);
    for (const q of questions) {
      if (!q.rating) problems.push(`${q.id}: rating missing`);
      if (q.pointsCovered > q.modelAnswerPoints.length)
        problems.push(`${q.id}: covered points exceed model answer`);
      if (q.modelAnswerPoints.length === 0) problems.push(`${q.id}: no model answer recorded`);
    }
    const rated = questions.filter((q) => q.rating);
    const sat = rated.filter((q) => q.rating === "satisfactory").length;
    const pct = rated.length ? Math.round((sat / rated.length) * 1000) / 10 : 0;
    return {
      satisfactoryPct: pct,
      understandingConfirmed: !problems.length && pct >= satisfactoryPct,
      weakCriteria: [
        ...new Set(rated.filter((q) => q.rating !== "satisfactory").map((q) => q.criterionId)),
      ],
      problems,
    };
  },
);
